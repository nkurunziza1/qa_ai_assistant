#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${1:-$ROOT/deploy/aws.apprunner.env}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing env file: $ENV_FILE" >&2
  echo "Create it from: $ROOT/deploy/aws.apprunner.env.example" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

require_var() {
  local name="$1"
  if [[ -z "${!name:-}" ]]; then
    echo "Missing required variable: $name" >&2
    exit 1
  fi
}

require_var AWS_REGION
require_var AWS_ACCOUNT_ID
require_var ECR_REPOSITORY
require_var IMAGE_TAG
require_var APP_RUNNER_SERVICE_NAME
require_var APP_RUNNER_ECR_ACCESS_ROLE_ARN
require_var APP_RUNNER_PORT

IMAGE_URI="${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/${ECR_REPOSITORY}:${IMAGE_TAG}"
TMP_ENV_JSON="$(mktemp)"
TMP_SOURCE_CONFIG_JSON="$(mktemp)"

python3 - <<'PY' "$ENV_FILE" "$TMP_ENV_JSON"
import json
import sys

env_file = sys.argv[1]
out_file = sys.argv[2]
skip = {
    "AWS_REGION",
    "AWS_ACCOUNT_ID",
    "ECR_REPOSITORY",
    "IMAGE_TAG",
    "APP_RUNNER_SERVICE_NAME",
    "APP_RUNNER_ECR_ACCESS_ROLE_ARN",
    "APP_RUNNER_PORT",
}
items = {}
with open(env_file, "r", encoding="utf-8") as f:
    for raw in f:
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if key in skip:
            continue
        items[key] = value.strip()

with open(out_file, "w", encoding="utf-8") as f:
    json.dump(items, f)
PY

python3 - <<'PY' "$TMP_ENV_JSON" "$TMP_SOURCE_CONFIG_JSON" "$APP_RUNNER_ECR_ACCESS_ROLE_ARN" "$IMAGE_URI" "$APP_RUNNER_PORT"
import json
import sys

env_items_file = sys.argv[1]
out_file = sys.argv[2]
access_role_arn = sys.argv[3]
image_uri = sys.argv[4]
app_port = sys.argv[5]

with open(env_items_file, "r", encoding="utf-8") as f:
    env_items = json.load(f)

source_config = {
    "AuthenticationConfiguration": {"AccessRoleArn": access_role_arn},
    "AutoDeploymentsEnabled": True,
    "ImageRepository": {
        "ImageIdentifier": image_uri,
        "ImageRepositoryType": "ECR",
        "ImageConfiguration": {
            "Port": app_port,
            "RuntimeEnvironmentVariables": env_items,
        },
    },
}

with open(out_file, "w", encoding="utf-8") as f:
    json.dump(source_config, f)
PY

echo "Ensuring ECR repository exists..."
aws ecr describe-repositories \
  --region "$AWS_REGION" \
  --repository-names "$ECR_REPOSITORY" >/dev/null 2>&1 || \
aws ecr create-repository \
  --region "$AWS_REGION" \
  --repository-name "$ECR_REPOSITORY" >/dev/null

echo "Logging in to ECR..."
aws ecr get-login-password --region "$AWS_REGION" \
  | docker login --username AWS --password-stdin "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com"

echo "Building Docker image..."
docker build -t "${ECR_REPOSITORY}:${IMAGE_TAG}" "$ROOT"

echo "Tagging and pushing image..."
docker tag "${ECR_REPOSITORY}:${IMAGE_TAG}" "$IMAGE_URI"
docker push "$IMAGE_URI"

SERVICE_ARN="$(
  aws apprunner list-services --region "$AWS_REGION" \
    --query "ServiceSummaryList[?ServiceName=='${APP_RUNNER_SERVICE_NAME}'].ServiceArn | [0]" \
    --output text
)"

if [[ "$SERVICE_ARN" == "None" || -z "$SERVICE_ARN" ]]; then
  echo "Creating App Runner service..."
  aws apprunner create-service \
    --region "$AWS_REGION" \
    --service-name "$APP_RUNNER_SERVICE_NAME" \
    --source-configuration "file://${TMP_SOURCE_CONFIG_JSON}"
else
  echo "Updating App Runner service..."
  aws apprunner update-service \
    --region "$AWS_REGION" \
    --service-arn "$SERVICE_ARN" \
    --source-configuration "file://${TMP_SOURCE_CONFIG_JSON}"
fi

rm -f "$TMP_ENV_JSON" "$TMP_SOURCE_CONFIG_JSON"
echo "Deployment request submitted."
