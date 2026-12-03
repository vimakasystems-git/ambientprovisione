import hmac
import hashlib
import json
import logging
import os
import re
import time
from pathlib import Path
from uuid import UUID

LOG = logging.getLogger(__name__)
PROFILES = {"linux-python", "linux-node", "windows-dotnet", "windows-python"}
MODEL = "qwen2.5:1.5b"
TERMINAL = {"closed", "expired", "failed"}
CHECKS = {
    "linux-python": "set -eu\ngit --version\npython3 -c 'print(42)'",
    "linux-node": "set -eu\ngit --version\nnode -e 'console.log(42)'\nnpm --version",
    "windows-dotnet": '$ErrorActionPreference="Stop"; git --version; if ($LASTEXITCODE) { exit 1 }; dotnet --list-sdks; if ($LASTEXITCODE -or -not (dotnet --list-sdks)) { exit 1 }',
    "windows-python": '$ErrorActionPreference="Stop"; git --version; if ($LASTEXITCODE) { exit 1 }; python -c "print(42)"; if ($LASTEXITCODE) { exit 1 }',
}
MODEL_CHECK = """\ncurl -fsS --max-time 90 http://127.0.0.1:11434/api/generate -H 'Content-Type: application/json' -d '{"model":"qwen2.5:1.5b","prompt":"Say hello","stream":false,"options":{"num_predict":4}}' | python3 -c 'import json,sys; r=json.load(sys.stdin); assert r["done"] and r["response"]'"""


def cfg(key):
    return os.environ[key]


def now():
    return int(time.time())


def conditional(exc):
    return aws_code(exc) == "ConditionalCheckFailedException"


def aws_code(exc):
    return getattr(exc, "response", {}).get("Error", {}).get("Code", "")


def valid_id(value):
    try:
        return isinstance(value, str) and str(UUID(value, version=4)) == value
    except ValueError:
        return False


def valid_plan(plan):
    return isinstance(plan, dict) and isinstance(plan.get("profile"), str) and plan["profile"] in PROFILES and (
        type(plan.get("hours")) is int and plan["hours"] in [2, 4, 8, 24]
    ) and (plan.get("model") == "none" or (plan.get("model") == MODEL and plan["profile"].startswith("linux-")))


def owners():
    approved = {email.strip() for email in cfg("ALLOWED_OWNERS").lower().split(",") if email.strip()}
    if not 1 <= len(approved) <= 20 or not all(re.fullmatch(r"[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}", email) and len(email) <= 128 for email in approved):
        raise ValueError("Lista de identidades do piloto inválida")
    return approved


class Ledger:
    def __init__(self, table):
        self.table = table

    def get(self, owner):
        return self.table.get_item(Key={"owner": owner}, ConsistentRead=True).get("Item", {"owner": owner, "jobs": []})

    def save(self, row, jobs):
        rev = int(row.get("revision", 0))
        options = {"ConditionExpression": "attribute_not_exists(#revision)", "ExpressionAttributeNames": {"#revision": "revision"}}
        if rev:
            options.update(ConditionExpression="#revision = :previous", ExpressionAttributeValues={":previous": rev})
        try:
            self.table.put_item(Item={**row, "jobs": jobs[:30], "revision": rev + 1}, **options)
            return True
        except Exception as exc:
            if not conditional(exc):
                raise
            return False

    def replace(self, row, job):
        return self.save(row, [job if item["id"] == job["id"] else item for item in row["jobs"]])

    def reserve(self, owner, timestamp):
        try:
            self.table.update_item(
                Key={"owner": f"quota#{owner}#{timestamp // 86400}"},
                UpdateExpression="SET purge = :ttl ADD calls :one",
                ConditionExpression="attribute_not_exists(calls) OR calls < :maximum",
                ExpressionAttributeValues={":ttl": timestamp + 172800, ":one": 1, ":maximum": 6},
            )
            return True
        except Exception as exc:
            if not conditional(exc):
                raise
            return False

    def scan(self):
        options = {"ConsistentRead": True, "FilterExpression": "attribute_exists(jobs)"}
        while True:
            response = self.table.scan(**options)
            yield from response["Items"]
            if not response.get("LastEvaluatedKey"):
                return
            options["ExclusiveStartKey"] = response["LastEvaluatedKey"]


def public(job):
    result = {key: job[key] for key in ("id", "owner", "profile", "hours", "model", "state", "created", "expires", "region", "events")}
    if job["state"] == "ready" and not job.get("requested_end"):
        result["instance"] = job["instance"]
    if job.get("requested_end") and job["state"] not in TERMINAL:
        result["state"] = "closing"
    return result


def event(job, state, label, timestamp, **fields):
    return {**job, **fields, "state": state, "events": [*job["events"], {"at": timestamp, "label": label}]}


def operate(ledger, owner, body, timestamp, region):
    action = body.get("action")
    if action == "reservePlan":
        if ledger.reserve(owner, timestamp):
            return 200, {"ok": True}
        return 429, {"error": "Limite de seis interpretações por dia UTC. Use o formulário de catálogo."}
    if action == "list":
        return 200, {"jobs": [public(job) for job in ledger.get(owner)["jobs"]]}
    if action == "adminList":
        latest = [job for row in ledger.scan() for job in row["jobs"][:1]]
        latest.sort(key=lambda job: job["created"], reverse=True)
        summaries = []
        for job in latest:
            item = public(job)
            summaries.append({key: item[key] for key in ("owner", "profile", "state", "expires")})
        return 200, {"environments": summaries[:50]}
    job_id = body.get("id")
    if action not in ("create", "cancel") or not valid_id(job_id):
        return 400, {"error": "Operação ou identificador inválido."}
    plan = body.get("plan")
    if action == "create" and not valid_plan(plan):
        return 400, {"error": "Plano fora do catálogo."}
    for _ in range(4):
        row = ledger.get(owner)
        jobs = row["jobs"]
        existing = next((job for job in jobs if job["id"] == job_id), None)
        if action == "cancel":
            if not existing:
                return 404, {"error": "Solicitação inexistente."}
            if existing["state"] in TERMINAL or existing.get("requested_end"):
                return 200, {"job": public(existing)}
            changed = event(existing, existing["state"], "Encerramento solicitado", timestamp, requested_end="closed")
            if ledger.replace(row, changed):
                return 202, {"job": public(changed)}
        elif existing:
            if any(existing[key] != plan[key] for key in ("profile", "hours", "model")):
                return 409, {"error": "Identificador já usado para outro plano."}
            return 200, {"job": public(existing)}
        else:
            if any(job["state"] not in TERMINAL for job in jobs):
                return 409, {"error": "Você já tem uma solicitação ativa ou em encerramento."}
            if sum(int(job["created"]) // 86400 == timestamp // 86400 for job in jobs) >= 3:
                return 429, {"error": "Limite de três ambientes por dia UTC."}
            job = event({
                "id": job_id, "owner": owner, "created": timestamp, "region": region,
                "expires": timestamp + plan["hours"] * 3600, "events": [],
                **{key: plan[key] for key in ("profile", "hours", "model")},
            }, "queued", "Solicitação registrada", timestamp)
            if ledger.save(row, [job, *jobs]):
                return 202, {"job": public(job)}
    return 409, {"error": "A solicitação mudou. Atualize o painel e tente novamente."}


class Cloud:
    def __init__(self, cfn, ssm):
        self.cfn = cfn
        self.ssm = ssm

    @staticmethod
    def name(job):
        prefix = hashlib.sha256(job["owner"].encode()).hexdigest()[:12]
        return f'vimaka-dev-{prefix}-{job["id"]}'

    def stack(self, job):
        name = self.name(job)
        try:
            return self.cfn.describe_stacks(StackName=name)["Stacks"][0]
        except Exception as exc:
            if aws_code(exc) == "ValidationError" and f"stack with id {name} does not exist" in str(exc).lower():
                return None
            raise

    def launch(self, job):
        params = job["launch"]
        self.cfn.create_stack(
            StackName=self.name(job), ClientRequestToken=job["id"], OnFailure="ROLLBACK", TimeoutInMinutes=15,
            RoleARN=cfg("STACK_ROLE"),
            TemplateBody=Path(__file__).with_name("vm.json").read_text(),
            Parameters=[
                {"ParameterKey": key, "ParameterValue": str(value)}
                for key, value in {
                    "Ami": params["ami"], "InstanceType": params["type"], "Subnet": params["subnet"], "SecurityGroup": params["sg"],
                    "InstanceProfile": params["profile"], "Owner": job["owner"], "JobId": job["id"],
                }.items()
            ],
        )

    def delete(self, stack_id):
        self.cfn.delete_stack(StackName=stack_id, RoleARN=cfg("STACK_ROLE"))

    def verify(self, job, instance):
        response = self.ssm.describe_instance_information(Filters=[{"Key": "InstanceIds", "Values": [instance]}])
        if not any(i["PingStatus"] == "Online" for i in response["InstanceInformationList"]):
            return None
        linux = job["profile"].startswith("linux-")
        command = CHECKS[job["profile"]]
        if job["model"] == MODEL:
            command += MODEL_CHECK
        elif linux:
            command += "\nsystemctl disable --now ollama.service"
        return self.ssm.send_command(
            InstanceIds=[instance], DocumentName="AWS-RunShellScript" if linux else "AWS-RunPowerShellScript",
            Parameters={"commands": [command], "executionTimeout": ["120"]}, TimeoutSeconds=120,
        )["Command"]["CommandId"]

    def check_status(self, job):
        try:
            return self.ssm.get_command_invocation(CommandId=job["check"], InstanceId=job["instance"])["Status"]
        except Exception as exc:
            if aws_code(exc) == "InvocationDoesNotExist":
                return "Pending"
            raise


def launch_settings(job):
    prefix = "LINUX_" if job["profile"].startswith("linux-") else "WINDOWS_"
    return {"ami": cfg(prefix + "AMI"), "type": cfg(prefix + "TYPE"), "subnet": cfg("SUBNET"),
            "sg": cfg("SECURITY_GROUP"), "profile": cfg("INSTANCE_PROFILE")}


def reconcile(ledger, cloud, row, job, timestamp):
    state = job["state"]
    end = job.get("requested_end")
    if end or timestamp >= job["expires"] or (state != "ready" and timestamp - job["created"] >= 1200):
        if not end:
            end = "expired" if timestamp >= job["expires"] else "failed"
            label = "Validade atingida" if end == "expired" else "Prazo de provisionamento excedido"
            ledger.replace(row, event(job, state, label, timestamp, requested_end=end))
            return
        if state != "closing":
            ledger.replace(row, event(job, "closing", "Remoção dos recursos iniciada", timestamp, cleanup_since=timestamp))
            return
        stack = cloud.stack(job) if job.get("launch") else None
        if stack and stack["StackStatus"] not in ("DELETE_COMPLETE", "DELETE_IN_PROGRESS"):
            cloud.delete(stack["StackId"])
        if (stack and stack["StackStatus"] == "DELETE_COMPLETE") or (not stack and (not job.get("launch") or timestamp - job["cleanup_since"] >= 180)):
            ledger.replace(row, event(job, end, "Remoção confirmada", timestamp))
        return

    if state == "queued":
        ledger.replace(row, event(job, "launching", "Perfil e configuração AWS fixados", timestamp, launch=launch_settings(job)))
        return
    if state == "ready":
        return
    if state == "launching":
        stack = cloud.stack(job)
        if not stack:
            try:
                cloud.launch(job)
            except Exception as exc:
                if aws_code(exc) != "AlreadyExistsException":
                    raise
            return
        stack_state = stack["StackStatus"]
        if stack_state == "CREATE_COMPLETE":
            instance = next(output["OutputValue"] for output in stack["Outputs"] if output["OutputKey"] == "Instance")
            check = cloud.verify(job, instance)
            if check:
                ledger.replace(row, event(job, "verifying", "Smoke test enviado pelo Systems Manager", timestamp, instance=instance, check=check))
        elif "FAILED" in stack_state or "ROLLBACK" in stack_state:
            ledger.replace(row, event(job, state, "A AWS reverteu a criação da VM", timestamp, requested_end="failed"))
        return
    if state == "verifying":
        result = cloud.check_status(job)
        if result == "Success":
            ledger.replace(row, event(job, "ready", "Smoke test aprovado e instruções de acesso disponíveis", timestamp))
        elif result not in ("Pending", "InProgress", "Delayed", "Cancelling"):
            ledger.replace(row, event(job, state, "Smoke test falhou", timestamp, requested_end="failed"))


def scheduled(ledger, cloud, context):
    for row in ledger.scan():
        if context.get_remaining_time_in_millis() < 15000:
            raise RuntimeError("Prazo de reconciliação esgotado")
        for job in row["jobs"]:
            if job["state"] in TERMINAL:
                continue
            try:
                reconcile(ledger, cloud, row, job, now())
            except Exception:
                LOG.exception("Falha de reconciliação no ambiente %s", job["id"])


def response(code, body):
    return {"statusCode": code, "headers": {"content-type": "application/json", "cache-control": "no-store"},
            "body": json.dumps(body, default=int, ensure_ascii=False)}


def api_handler(event, context):
    import boto3
    from botocore.config import Config
    try:
        supplied = (event.get("headers") or {}).get("authorization", "")
        token = boto3.client("secretsmanager", config=Config(connect_timeout=2, read_timeout=3)).get_secret_value(
            SecretId=cfg("SHARED_SECRET")
        )["SecretString"]
        if not hmac.compare_digest(supplied.encode(), ("Bearer " + token).encode()):
            return response(401, {"error": "Credencial do provisionador inválida."})
        raw = event.get("body") or ""
        if event.get("isBase64Encoded") or len(raw) > 9000:
            return response(400, {"error": "Corpo inválido."})
        body = json.loads(raw or "{}")
        if not isinstance(body, dict) or not isinstance(body.get("owner"), str) or body["owner"] not in owners():
            return response(403, {"error": "Seu usuário não está habilitado neste piloto."})
        ledger = Ledger(boto3.resource("dynamodb").Table(cfg("TABLE")))
        return response(*operate(ledger, body["owner"], body, now(), cfg("AWS_REGION")))
    except (json.JSONDecodeError, TypeError):
        return response(400, {"error": "Corpo inválido."})
    except Exception:
        LOG.exception("Falha no provisionador")
        return response(503, {"error": "Provisionador indisponível. Consulte a lista antes de reenviar."})


def worker_handler(event, context):
    import boto3
    from botocore.config import Config
    config = Config(connect_timeout=2, read_timeout=5, retries={"total_max_attempts": 1})
    ledger = Ledger(boto3.resource("dynamodb", config=config).Table(cfg("TABLE")))
    return scheduled(ledger, Cloud(boto3.client("cloudformation", config=config), boto3.client("ssm", config=config)), context)
