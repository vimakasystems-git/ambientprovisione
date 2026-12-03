#!/usr/bin/env python3
"""Coleta evidências somente leitura da homologação AWS do AmbientProvisione."""

import argparse
import json
import re
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from uuid import UUID


class CheckError(Exception):
    """Um requisito do ensaio não foi atendido."""


class AwsError(CheckError):
    def __init__(self, operation, code):
        super().__init__(f"{operation}: {code}")
        self.code = code


def require(condition, message):
    if not condition:
        raise CheckError(message)


def aws(profile, region, service, operation, *arguments):
    cmd = [
        "aws", "--profile", profile, "--region", region, "--no-cli-pager",
        "--no-cli-auto-prompt", "--output", "json", "--cli-connect-timeout", "5",
        "--cli-read-timeout", "12", service, operation, *arguments,
    ]
    try:
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=25, check=False)
    except FileNotFoundError as exc:
        raise CheckError("AWS CLI v2 não encontrado.") from exc
    except subprocess.TimeoutExpired as exc:
        raise CheckError(f"{service}/{operation}: tempo limite.") from exc
    if result.returncode:
        error = re.search(r"An error occurred \(([^)]+)\)", result.stderr)
        code = error.group(1) if error else f"AWS CLI retornou código {result.returncode}"
        raise AwsError(f"{service}/{operation}", code)
    try:
        return json.loads(result.stdout)
    except json.JSONDecodeError as exc:
        raise CheckError(f"{service}/{operation}: saída JSON inválida.") from exc


def identity(profile, region, account):
    info = aws(profile, region, "sts", "get-caller-identity")
    require(info.get("Account") == account, "O perfil AWS aponta para outra conta.")
    return info


def two_test_identities(args):
    people = [identity(p, args.region, args.account) for p in (args.profile_a, args.profile_b)]
    require(
        all(re.search(r":assumed-role/AWSReservedSSO_[^/]+/", p.get("Arn", "")) for p in people),
        "Os dois perfis de teste precisam usar roles do IAM Identity Center.",
    )
    session_names = {p["Arn"].rsplit("/", 1)[-1].casefold() for p in people}
    require(len(session_names) == 2, "Use dois usuários distintos no IAM Identity Center.")


def broker_stack(args):
    data = aws(args.profile, args.region, "cloudformation", "describe-stacks", "--stack-name", args.stack)
    stacks = data.get("Stacks", [])
    require(len(stacks) == 1, "Stack do broker não identificada.")
    stack = stacks[0]
    require(stack.get("StackStatus") in {"CREATE_COMPLETE", "UPDATE_COMPLETE", "UPDATE_ROLLBACK_COMPLETE"}, "Stack do broker não está estável.")
    params = {item["ParameterKey"]: item.get("ParameterValue", "") for item in stack.get("Parameters", [])}
    return stack, params


def preflight(args):
    two_test_identities(args)
    stack, params = broker_stack(args)
    owners = {value.strip().lower() for value in params.get("AllowedOwners", "").split(",") if value.strip()}
    require(args.owner_a.lower() != args.owner_b.lower(), "Os usuários de teste precisam ser distintos.")
    require({args.owner_a.lower(), args.owner_b.lower()} <= owners, "Inclua os dois usuários de teste em AllowedOwners.")
    require(params.get("IntakeMode", "open") == "open", "A criação de pedidos está pausada.")
    outputs = {item["OutputKey"]: item.get("OutputValue", "") for item in stack.get("Outputs", [])}
    require(outputs.get("BrokerUrl", "").startswith("https://") and outputs["BrokerUrl"].endswith("/jobs"), "A stack não publica BrokerUrl com /jobs.")

    results = []
    for key, windows in (("LinuxAmi", False), ("WindowsAmi", True)):
        ami = params.get(key, "")
        require(re.fullmatch(r"ami-[0-9a-f]{8,17}", ami), f"{key} inválida ou ausente na stack.")
        images = aws(args.profile, args.region, "ec2", "describe-images", "--image-ids", ami).get("Images", [])
        require(len(images) == 1, f"{key} inacessível.")
        image = images[0]
        require(image.get("State") == "available" and image.get("RootDeviceType") == "ebs", f"{key} não está disponível com raiz EBS.")
        require((image.get("Platform") == "windows") == windows, f"{key} tem plataforma divergente.")
        mappings = {item["DeviceName"]: item["Ebs"] for item in image.get("BlockDeviceMappings", []) if "Ebs" in item}
        require(image.get("RootDeviceName") in mappings and all(item.get("DeleteOnTermination") is True for item in mappings.values()), f"{key} tem EBS sem exclusão automática.")
        results.append({"os": "windows" if windows else "linux", "ami": ami, "discos_descartaveis": True})
    return {"broker": stack["StackName"], "broker_url": outputs["BrokerUrl"], "identidades_federadas_distintas": True, "images": results}


def instance_for_request(args, request_id, owner, os_name, configured_ami):
    filters = [
        f"Name=tag:VimakaJob,Values={request_id}",
        "Name=tag:VimakaManaged,Values=true",
        "Name=instance-state-name,Values=pending,running,stopping,stopped",
    ]
    data = aws(args.profile, args.region, "ec2", "describe-instances", "--filters", *filters)
    instances = [item for reservation in data.get("Reservations", []) for item in reservation.get("Instances", [])]
    require(len(instances) == 1, f"O pedido {os_name} precisa ter uma única VM ativa.")
    instance = instances[0]
    tags = {item["Key"]: item["Value"] for item in instance.get("Tags", [])}
    require(tags.get("VimakaOwner", "").lower() == owner.lower(), f"Proprietário da VM {os_name} divergente.")
    stack_id = tags.get("aws:cloudformation:stack-id", "")
    stack_prefix = rf"arn:[a-z0-9-]+:cloudformation:{re.escape(args.region)}:{args.account}:stack/vimaka-dev-"
    require(re.fullmatch(stack_prefix + f"[0-9a-f]{{12}}-{request_id}/[0-9a-f-]+", stack_id), f"Stack do pedido {os_name} não identificada.")
    attached = {item["Ebs"]["VolumeId"]: item["Ebs"].get("DeleteOnTermination") for item in instance.get("BlockDeviceMappings", []) if item.get("Ebs", {}).get("VolumeId")}
    require(bool(attached), f"Nenhum EBS identificado na VM {os_name}.")
    volumes = aws(args.profile, args.region, "ec2", "describe-volumes", "--volume-ids", *sorted(attached)).get("Volumes", [])
    require({item["VolumeId"] for item in volumes} == set(attached), f"Inventário EBS incompleto na VM {os_name}.")
    instance_id = instance["InstanceId"]
    group_ids = {group["GroupId"] for group in instance.get("SecurityGroups", [])}
    groups = aws(args.profile, args.region, "ec2", "describe-security-groups", "--group-ids", *sorted(group_ids)).get("SecurityGroups", []) if group_ids else []
    ssm = aws(args.profile, args.region, "ssm", "describe-instance-information", "--filters", f"Key=InstanceIds,Values={instance_id}")
    private_ip_only = not instance.get("PublicIpAddress") and all(
        not nic.get("Association", {}).get("PublicIp") and not nic.get("Ipv6Addresses")
        for nic in instance.get("NetworkInterfaces", [])
    )
    return {
        "os": os_name,
        "request_id": request_id,
        "ami": instance.get("ImageId"),
        "configured_ami": configured_ami,
        "instance_id": instance_id,
        "stack_id": stack_id,
        "volumes": [
            {"id": v["VolumeId"], "encrypted": v.get("Encrypted") is True, "delete_on_termination": attached[v["VolumeId"]] is True}
            for v in volumes
        ],
        "checks": {
            "running": instance.get("State", {}).get("Name") == "running",
            "private_ip_only": private_ip_only,
            "no_ingress_rules": bool(groups) and {group["GroupId"] for group in groups} == group_ids and not any(group.get("IpPermissions") for group in groups),
            "configured_ami_matches": bool(configured_ami) and instance.get("ImageId") == configured_ami,
            "imds_v2": instance.get("MetadataOptions", {}).get("HttpTokens") == "required",
            "all_ebs_encrypted_and_disposable": all(v.get("Encrypted") is True and attached[v["VolumeId"]] is True for v in volumes),
            "ssm_online_expected_platform": any(
                item.get("PingStatus") == "Online" and item.get("PlatformType", "").lower() == os_name
                for item in ssm.get("InstanceInformationList", [])
            ),
        },
    }


def capture(args):
    require(args.owner_a.lower() != args.owner_b.lower(), "Os usuários precisam ser distintos.")
    require(args.linux_request != args.windows_request, "Informe UUIDs de pedidos distintos.")
    _, params = broker_stack(args)
    rows = [
        instance_for_request(args, args.linux_request, args.owner_a, "linux", params.get("LinuxAmi")),
        instance_for_request(args, args.windows_request, args.owner_b, "windows", params.get("WindowsAmi")),
    ]
    evidence = {
        "schema": 1, "account": args.account, "region": args.region,
        "captured_at": datetime.now(timezone.utc).isoformat(), "instances": rows,
    }
    with args.output.open("x", encoding="utf-8") as stream:
        json.dump(evidence, stream, indent=2, ensure_ascii=False)
        stream.write("\n")
    return {"evidence": str(args.output), "checks": {row["os"]: row["checks"] for row in rows}}, all(
        all(row["checks"].values()) for row in rows
    )


def absent_or(action, absent_error):
    try:
        return action()
    except AwsError as exc:
        if exc.code == absent_error:
            return None
        raise


def cleanup(args):
    evidence = json.loads(args.snapshot.read_text(encoding="utf-8"))
    require(evidence.get("schema") == 1 and evidence.get("account") == args.account and evidence.get("region") == args.region, "Evidência de outra conta, região ou formato.")
    rows = evidence.get("instances", [])
    require(len(rows) == 2 and {item.get("os") for item in rows} == {"linux", "windows"}, "Evidência deve conter uma VM Linux e uma Windows.")
    outcome = []
    for row in rows:
        instance_id = row["instance_id"]
        require(re.fullmatch(r"i-[0-9a-f]{8,17}", instance_id), "Identificador de instância inválido.")
        result = absent_or(lambda: aws(args.profile, args.region, "ec2", "describe-instances", "--instance-ids", instance_id), "InvalidInstanceID.NotFound")
        instances = [i for res in result.get("Reservations", []) for i in res.get("Instances", [])] if result else []
        terminated = result is None or (len(instances) == 1 and instances[0]["State"]["Name"] == "terminated")
        volume_checks = {}
        require(bool(row.get("volumes")), "Evidência sem os volumes que foram anexados.")
        for item in row["volumes"]:
            volume_id = item["id"]
            require(re.fullmatch(r"vol-[0-9a-f]{8,17}", volume_id), "Identificador de volume inválido.")
            volume = absent_or(lambda: aws(args.profile, args.region, "ec2", "describe-volumes", "--volume-ids", volume_id), "InvalidVolume.NotFound")
            volume_checks[volume_id] = volume is None or (
                len(volume.get("Volumes", [])) == 1 and volume["Volumes"][0].get("State") == "deleted"
            )
        stack_id = row["stack_id"]
        prefix = rf"arn:[a-z0-9-]+:cloudformation:{re.escape(args.region)}:{args.account}:stack/vimaka-dev-[0-9a-f-]+/[0-9a-f-]+"
        require(re.fullmatch(prefix, stack_id), "Identificador de stack inválido.")
        # Consultar pelo ARN da stack excluída mantém a evidência explícita de DELETE_COMPLETE.
        data = aws(args.profile, args.region, "cloudformation", "describe-stacks", "--stack-name", stack_id)
        stacks = data.get("Stacks", [])
        removed = len(stacks) == 1 and stacks[0].get("StackStatus") == "DELETE_COMPLETE"
        outcome.append({"os": row["os"], "instance_terminated": terminated, "stack_deleted": removed, "volumes_deleted": volume_checks})
    passed = all(r["instance_terminated"] and r["stack_deleted"] and all(r["volumes_deleted"].values()) for r in outcome)
    return {"instances": outcome, "checked_at": datetime.now(timezone.utc).isoformat()}, passed


def request_uuid(value):
    try:
        parsed = UUID(value)
        if parsed.version == 4:
            return str(parsed)
    except ValueError:
        pass
    raise argparse.ArgumentTypeError("Use o UUID v4 do pedido.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for item in ("profile", "region", "account"):
        parser.add_argument("--" + item, required=True)
    subs = parser.add_subparsers(dest="mode", required=True)
    initial = subs.add_parser("preflight", help="Verificar conta, perfis, stack e AMIs.")
    first = subs.add_parser("capture", help="Registrar a instância e todos os EBS antes de encerrar.")
    final = subs.add_parser("cleanup", help="Confirmar remoção usando a evidência anterior ao encerramento.")
    for key in ("stack", "profile-a", "profile-b"):
        initial.add_argument("--" + key, required=True)
    for check in (initial, first):
        for key in ("owner-a", "owner-b"):
            check.add_argument("--" + key, required=True)
    first.add_argument("--stack", required=True)
    first.add_argument("--linux-request", required=True, type=request_uuid)
    first.add_argument("--windows-request", required=True, type=request_uuid)
    first.add_argument("--output", required=True, type=Path)
    final.add_argument("--snapshot", required=True, type=Path)
    final.add_argument("--wait-seconds", default=0, type=int, metavar="0–1800")
    args = parser.parse_args()
    try:
        require(re.fullmatch(r"[0-9]{12}", args.account), "Informe a conta AWS de homologação (12 dígitos).")
        identity(args.profile, args.region, args.account)
        if args.mode == "preflight":
            data, success = preflight(args), True
        elif args.mode == "capture":
            data, success = capture(args)
        else:
            require(0 <= args.wait_seconds <= 1800, "Use uma espera de 0 a 1800 segundos por execução.")
            deadline = time.monotonic() + args.wait_seconds
            while True:
                data, success = cleanup(args)
                if success or time.monotonic() >= deadline:
                    break
                time.sleep(min(15, max(0, deadline - time.monotonic())))
        print(json.dumps({"passed": success, **data}, indent=2, ensure_ascii=False))
        return 0 if success else 1
    except (CheckError, OSError, KeyError, ValueError, TypeError) as exc:
        print(f"Homologação interrompida: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
