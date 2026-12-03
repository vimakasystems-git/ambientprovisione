import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("aws_homologacao", Path(__file__).resolve().parents[1] / "scripts/aws-homologacao.py")
hom = importlib.util.module_from_spec(spec)
spec.loader.exec_module(hom)
ACCOUNT = "012345678901"
REGION = "sa-east-1"
JOBS = ("a0000000-0000-4000-8000-000000000001", "a0000000-0000-4000-8000-000000000002")
INSTANCES = ("i-00000001", "i-00000002")
VOLUMES = ("vol-00000001", "vol-00000002")


class SandboxEvidenceTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        output = Path(directory.name) / "evidence.json"
        self.args = SimpleNamespace(
            profile="audit", profile_a="pilot-a", profile_b="pilot-b", region=REGION, account=ACCOUNT,
            stack="ambient-test", owner_a="pilot-a@example.test", owner_b="pilot-b@example.test",
            linux_request=JOBS[0], windows_request=JOBS[1], output=output, snapshot=output,
        )
        self.old_disk = False
        self.denied = False
        self.disk_encrypted = True

    def fixture(self, profile, region, service, operation, *argv):
        if (service, operation) == ("sts", "get-caller-identity"):
            return {"Account": ACCOUNT, "Arn": f"arn:aws:sts::{ACCOUNT}:assumed-role/AWSReservedSSO_Test_demo/{profile}"}
        if (service, operation) == ("cloudformation", "describe-stacks"):
            if "ambient-test" in argv:
                return {"Stacks": [{
                    "StackName": "ambient-test", "StackStatus": "CREATE_COMPLETE",
                    "Parameters": [
                        {"ParameterKey": "AllowedOwners", "ParameterValue": "pilot-a@example.test,pilot-b@example.test"},
                        {"ParameterKey": "LinuxAmi", "ParameterValue": "ami-00000001"},
                        {"ParameterKey": "WindowsAmi", "ParameterValue": "ami-00000002"},
                    ],
                    "Outputs": [{"OutputKey": "BrokerUrl", "OutputValue": "https://example.test/jobs"}],
                }]}
            return {"Stacks": [{"StackStatus": "DELETE_COMPLETE"}]}
        if operation == "describe-images":
            root = "/dev/sda1"
            return {"Images": [{
                "State": "available", "RootDeviceType": "ebs", "RootDeviceName": root,
                "Platform": "windows" if argv[-1].endswith("02") else None,
                "BlockDeviceMappings": [{"DeviceName": root, "Ebs": {"DeleteOnTermination": True}}],
            }]}
        if operation == "describe-instances":
            if "--instance-ids" in argv:
                raise hom.AwsError("ec2/describe-instances", "InvalidInstanceID.NotFound")
            index = 0 if JOBS[0] in argv[1] else 1
            owner = (self.args.owner_a, self.args.owner_b)[index]
            return {"Reservations": [{"Instances": [{
                "InstanceId": INSTANCES[index], "State": {"Name": "running"},
                "ImageId": "ami-00000001" if index == 0 else "ami-00000002",
                "SecurityGroups": [{"GroupId": "sg-abcdef01"}],
                "MetadataOptions": {"HttpTokens": "required"},
                "BlockDeviceMappings": [{"Ebs": {"VolumeId": VOLUMES[index], "DeleteOnTermination": True}}],
                "Tags": [
                    {"Key": "VimakaOwner", "Value": owner},
                    {"Key": "aws:cloudformation:stack-id", "Value": f"arn:aws:cloudformation:{REGION}:{ACCOUNT}:stack/vimaka-dev-abcdef123456-{JOBS[index]}/abc-123"},
                ],
            }]}]}
        if operation == "describe-security-groups":
            return {"SecurityGroups": [{"GroupId": "sg-abcdef01", "IpPermissions": []}]}
        if operation == "describe-instance-information":
            return {"InstanceInformationList": [{"PingStatus": "Online", "PlatformType": "Windows" if argv[-1].endswith("02") else "Linux"}]}
        if operation == "describe-volumes":
            return {"Volumes": [{"VolumeId": argv[-1], "Encrypted": self.disk_encrypted}]}
        raise AssertionError((service, operation, argv))

    def capture_once(self):
        with patch.object(hom, "aws", side_effect=self.fixture):
            return hom.capture(self.args)

    def teardown_fixture(self, profile, region, service, operation, *argv):
        if operation == "describe-volumes":
            if self.denied:
                raise hom.AwsError("ec2/describe-volumes", "UnauthorizedOperation")
            if self.old_disk and argv[-1] == VOLUMES[0]:
                return {"Volumes": [{"VolumeId": VOLUMES[0], "State": "available"}]}
            raise hom.AwsError("ec2/describe-volumes", "InvalidVolume.NotFound")
        return self.fixture(profile, region, service, operation, *argv)

    def test_preflight_uses_distinct_sso_profiles_and_validates_images(self):
        with patch.object(hom, "aws", side_effect=self.fixture):
            self.assertTrue(hom.preflight(self.args)["identidades_federadas_distintas"])
            self.args.profile_b = self.args.profile_a
            with self.assertRaisesRegex(hom.CheckError, "dois usuários"):
                hom.preflight(self.args)

    def test_capture_keeps_evidence_when_a_volume_is_unencrypted(self):
        self.disk_encrypted = False
        result, passed = self.capture_once()
        self.assertFalse(passed)
        self.assertFalse(result["checks"]["linux"]["all_ebs_encrypted_and_disposable"])
        self.assertEqual(len(json.loads(self.args.output.read_text())["instances"]), 2)

    def test_cleanup_requires_every_captured_disk_and_stops_on_permission_error(self):
        self.assertTrue(self.capture_once()[1])
        with patch.object(hom, "aws", side_effect=self.teardown_fixture):
            self.assertTrue(hom.cleanup(self.args)[1])
            self.old_disk = True
            result, passed = hom.cleanup(self.args)
            self.assertFalse(passed)
            self.assertEqual(result["instances"][0]["volumes_deleted"], {VOLUMES[0]: False})
            self.denied = True
            with self.assertRaisesRegex(hom.AwsError, "UnauthorizedOperation"):
                hom.cleanup(self.args)
