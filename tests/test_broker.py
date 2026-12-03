import copy
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "aws" / "broker"))
from app import DAY, Ledger, operate, reconcile, scheduled, valid_plan

OWNER = "alice@example.com"
PLAN = {"profile": "linux-python", "hours": 2, "model": "none"}


class Conflict(Exception):
    response = {"Error": {"Code": "ConditionalCheckFailedException"}}


class Table:
    def __init__(self):
        self.rows = {}

    def get_item(self, Key, **kwargs):
        value = self.rows.get(Key["owner"])
        return {"Item": copy.deepcopy(value)} if value else {}

    def put_item(self, Item, **kwargs):
        current = self.rows.get(Item["owner"], {})
        prior = kwargs.get("ExpressionAttributeValues", {}).get(":previous", 0)
        if current.get("revision", 0) != prior:
            raise Conflict()
        self.rows[Item["owner"]] = copy.deepcopy(Item)

    def delete_item(self, Key, ExpressionAttributeValues, **kwargs):
        if self.rows.get(Key["owner"], {}).get("revision") != ExpressionAttributeValues[":previous"]:
            raise Conflict()
        self.rows.pop(Key["owner"])

    def scan(self, **kwargs):
        return {"Items": [copy.deepcopy(row) for row in self.rows.values() if "jobs" in row]}

    def update_item(self, Key, ExpressionAttributeValues, **kwargs):
        row = self.rows.setdefault(Key["owner"], {})
        calls = row.get("calls", 0)
        if calls >= ExpressionAttributeValues[":maximum"]:
            raise Conflict()
        row["calls"] = calls + 1


class Cloud:
    def __init__(self):
        self.resource = None
        self.created = 0
        self.deleted = 0
        self.result = "Success"
        self.delete_error = None

    def stack(self, job):
        return self.resource

    def launch(self, job):
        self.created += 1
        self.resource = {"StackId": "stack-id", "StackStatus": "CREATE_COMPLETE",
                         "Outputs": [{"OutputKey": "Instance", "OutputValue": "i-test"}]}

    def verify(self, job, instance):
        return "check"

    def check_status(self, job):
        return self.result

    def delete(self, stack_id):
        self.deleted += 1
        if self.delete_error:
            raise self.delete_error
        self.resource = None


class BrokerTests(unittest.TestCase):
    def setUp(self):
        self.ledger = Ledger(Table())
        self.cloud = Cloud()
        self.key = str(uuid4())
        self.settings = {
            "LINUX_AMI": "ami", "LINUX_TYPE": "t3.medium",
            "WINDOWS_AMI": "ami-w", "WINDOWS_TYPE": "t3.large",
            "SUBNET": "subnet", "SECURITY_GROUP": "sg", "INSTANCE_PROFILE": "profile",
        }

    def action(self, action, timestamp=1000, owner=OWNER, intake_open=True, **fields):
        return operate(self.ledger, owner, {"action": action, "id": self.key, **fields}, timestamp, "us-east-1", intake_open)

    def make_ready(self):
        self.action("create", plan=PLAN)
        for timestamp in (1001, 1060, 1120, 1180):
            self.tick(timestamp)


    def tick(self, timestamp):
        row = self.ledger.get(OWNER)
        with patch.dict(os.environ, self.settings):
            reconcile(self.ledger, self.cloud, row, row["jobs"][0], timestamp)

    def test_idempotency_conflict_and_owner_isolation(self):
        self.assertEqual(self.action("create", plan=PLAN)[0], 202)
        self.assertEqual(self.action("create", plan=PLAN)[0], 200)
        self.assertEqual(self.action("create", plan={**PLAN, "hours": 24})[0], 409)
        self.assertEqual(self.action("cancel", owner="bob@example.com")[0], 404)
        self.assertEqual(self.action("list", owner="bob@example.com")[1]["jobs"], [])
        stale = self.ledger.get(OWNER)
        self.assertEqual(self.action("cancel")[0], 202)
        self.assertFalse(self.ledger.save(stale, stale["jobs"]))

    def test_creation_ready_and_expiry(self):
        self.make_ready()
        job = self.action("list")[1]["jobs"][0]
        self.assertEqual((self.cloud.created, job["state"], job["instance"]), (1, "ready", "i-test"))
        self.tick(8200)
        self.tick(8260)
        self.tick(8320)
        self.tick(8500)
        self.assertEqual(self.cloud.deleted, 1)
        self.assertEqual(self.action("list")[1]["jobs"][0]["state"], "expired")

    def test_failure_rolls_back(self):
        self.cloud.result = "Failed"
        self.action("create", plan={**PLAN, "profile": "windows-dotnet"})
        for timestamp in (1001, 1060, 1120, 1180, 1240, 1300, 1480):
            self.tick(timestamp)
        job = self.action("list")[1]["jobs"][0]
        self.assertEqual((job["state"], self.cloud.deleted), ("failed", 1))
        self.assertNotIn("instance", job)

    def test_cancel_before_launch_and_planning_limit(self):
        self.action("create", plan=PLAN)
        self.action("cancel")
        self.tick(1001)
        self.tick(1060)
        self.assertEqual(self.cloud.created, 0)
        self.assertEqual(self.action("list")[1]["jobs"][0]["state"], "closed")
        self.assertEqual([self.action("reservePlan")[0] for _ in range(7)], [200] * 6 + [429])
        self.assertEqual(self.action("reservePlan", timestamp=86400)[0], 200)

    def test_public_access_ends_even_before_worker_runs(self):
        self.make_ready()
        old = self.action("list", timestamp=8199)[1]["jobs"][0]
        expired = self.action("list", timestamp=8200)[1]["jobs"][0]
        self.assertIn("instance", old)
        self.assertNotIn("instance", expired)
        self.assertEqual(expired["state"], "closing")

    def test_operator_pause_preserves_existing_replay_and_cancel(self):
        self.assertEqual(self.action("reservePlan", intake_open=False)[0], 503)
        self.assertEqual(self.action("create", intake_open=False, plan=PLAN)[0], 503)
        self.assertEqual(self.action("create", plan=PLAN)[0], 202)
        self.assertEqual(self.action("create", intake_open=False, plan=PLAN)[0], 200)
        self.assertEqual(self.action("cancel", intake_open=False)[0], 202)

    def test_offboarding_does_not_launch_queued_orders(self):
        self.action("create", plan=PLAN)
        context = type("Context", (), {"get_remaining_time_in_millis": lambda self: 100000})()
        with patch("app.now", return_value=1001):
            scheduled(self.ledger, self.cloud, context, set(), 30)
        self.assertEqual(self.cloud.created, 0)
        self.assertEqual(self.action("list")[1]["jobs"][0]["state"], "closing")
        self.tick(1060)
        self.tick(1120)
        self.assertEqual(self.action("list")[1]["jobs"][0]["state"], "closed")

    def test_cleanup_retries_back_off_and_are_reported(self):
        self.make_ready()
        self.action("cancel", timestamp=1190)
        self.tick(1200)
        self.cloud.delete_error = RuntimeError("unavailable")
        with self.assertLogs("app", level="WARNING") as logs:
            for time in (1260, 1270, 1320, 1330, 1800):
                self.tick(time)
        self.assertTrue(any("VIMAKA_CLEANUP_DELAYED" in line for line in logs.output))
        self.assertEqual(self.cloud.deleted, 3)
        job = self.action("list", timestamp=1800)[1]["jobs"][0]
        self.assertTrue(job["cleanup_delayed"])
        self.assertEqual(sum("nova tentativa" in e["label"] for e in job["events"]), 1)
        self.cloud.delete_error = None
        with self.assertLogs("app", level="WARNING"):
            self.tick(2040)
            self.tick(2100)
        job = self.action("list", timestamp=2100)[1]["jobs"][0]
        self.assertEqual((job["state"], job["ended_at"]), ("closed", 2100))

    def test_history_expires_without_replaying_recent_id(self):
        self.action("create", plan=PLAN)
        self.action("cancel")
        self.tick(1001)
        self.tick(1060)
        row = self.ledger.get(OWNER)
        self.assertTrue(self.ledger.prune(row, 8 * DAY, 7))
        self.assertEqual(self.action("list", timestamp=8 * DAY)[1]["jobs"], [])
        self.assertEqual(self.action("create", timestamp=8 * DAY, plan=PLAN)[0], 409)
        row = self.ledger.get(OWNER)
        self.assertTrue(self.ledger.prune(row, 31 * DAY, 7))
        self.assertNotIn(OWNER, self.ledger.table.rows)

    def test_rejects_unapproved_parameters(self):
        self.assertFalse(valid_plan({**PLAN, "profile": "windows-python", "model": "qwen2.5:1.5b"}))
        self.assertFalse(valid_plan({**PLAN, "hours": True}))
        self.assertEqual(self.action("create", plan={**PLAN, "profile": {"cmd": "invalid"}})[0], 400)


if __name__ == "__main__":
    unittest.main()
