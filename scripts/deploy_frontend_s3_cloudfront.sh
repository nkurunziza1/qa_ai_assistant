#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${1:-$ROOT/deploy/aws.frontend.env}"
FRONTEND_DIR="$ROOT/frontend"
DIST_DIR="$FRONTEND_DIR/dist"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing env file: $ENV_FILE" >&2
  echo "Create it from: $ROOT/deploy/aws.frontend.env.example" >&2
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
require_var FRONTEND_BUCKET_NAME
require_var VITE_API_BASE_URL
require_var VITE_CLERK_PUBLISHABLE_KEY

# S3: lowercase, digits, hyphens, dots only; 3–63 chars; no underscores or uppercase.
if [[ "${#FRONTEND_BUCKET_NAME}" -lt 3 || "${#FRONTEND_BUCKET_NAME}" -gt 63 ]]; then
  echo "FRONTEND_BUCKET_NAME must be 3–63 characters (got ${#FRONTEND_BUCKET_NAME})." >&2
  exit 1
fi
if [[ "$FRONTEND_BUCKET_NAME" =~ [_A-Z] ]]; then
  echo "Invalid FRONTEND_BUCKET_NAME: S3 does not allow underscores or uppercase." >&2
  echo "Example: qa-assistant-frontend (names must be globally unique)." >&2
  exit 1
fi

echo "Installing frontend dependencies..."
npm --prefix "$FRONTEND_DIR" ci

TMP_ENV_FILE="$FRONTEND_DIR/.env.production.local"
cat >"$TMP_ENV_FILE" <<EOF
VITE_API_BASE_URL=$VITE_API_BASE_URL
VITE_CLERK_PUBLISHABLE_KEY=$VITE_CLERK_PUBLISHABLE_KEY
EOF

echo "Building frontend..."
npm --prefix "$FRONTEND_DIR" run build
rm -f "$TMP_ENV_FILE"

if [[ ! -d "$DIST_DIR" ]]; then
  echo "Build output missing at: $DIST_DIR" >&2
  exit 1
fi

echo "Ensuring S3 bucket exists..."
if ! aws s3api head-bucket --bucket "$FRONTEND_BUCKET_NAME" >/dev/null 2>&1; then
  if [[ "$AWS_REGION" == "us-east-1" ]]; then
    aws s3api create-bucket --bucket "$FRONTEND_BUCKET_NAME" >/dev/null
  else
    aws s3api create-bucket \
      --bucket "$FRONTEND_BUCKET_NAME" \
      --create-bucket-configuration "LocationConstraint=$AWS_REGION" >/dev/null
  fi
fi

aws s3api put-public-access-block \
  --bucket "$FRONTEND_BUCKET_NAME" \
  --public-access-block-configuration BlockPublicAcls=false,IgnorePublicAcls=false,BlockPublicPolicy=false,RestrictPublicBuckets=false >/dev/null

aws s3api put-bucket-policy \
  --bucket "$FRONTEND_BUCKET_NAME" \
  --policy "{
    \"Version\": \"2012-10-17\",
    \"Statement\": [{
      \"Sid\": \"PublicReadGetObject\",
      \"Effect\": \"Allow\",
      \"Principal\": \"*\",
      \"Action\": \"s3:GetObject\",
      \"Resource\": \"arn:aws:s3:::${FRONTEND_BUCKET_NAME}/*\"
    }]
  }" >/dev/null

aws s3 website "s3://${FRONTEND_BUCKET_NAME}/" \
  --index-document index.html \
  --error-document index.html

echo "Uploading static files..."
aws s3 sync "$DIST_DIR/" "s3://${FRONTEND_BUCKET_NAME}/" --delete --cache-control "public,max-age=31536000,immutable"
aws s3 cp "$DIST_DIR/index.html" "s3://${FRONTEND_BUCKET_NAME}/index.html" --cache-control "no-cache,no-store,must-revalidate"

if [[ -z "${CLOUDFRONT_DISTRIBUTION_ID:-}" ]]; then
  echo "Creating CloudFront distribution..."
  TMP_DIST_CONFIG="$(mktemp)"
  python3 - "$TMP_DIST_CONFIG" "$FRONTEND_BUCKET_NAME" "$AWS_REGION" <<'PY'
import json
import sys

out, bucket, region = sys.argv[1], sys.argv[2], sys.argv[3]
origin_domain = f"{bucket}.s3-website-{region}.amazonaws.com"
cfg = {
    "CallerReference": f"{bucket}-manual-test-navigator",
    "Comment": "Manual Test Navigator frontend",
    "Enabled": True,
    "DefaultRootObject": "index.html",
    "Origins": {
        "Quantity": 1,
        "Items": [
            {
                "Id": "s3-website-origin",
                "DomainName": origin_domain,
                "CustomOriginConfig": {
                    "HTTPPort": 80,
                    "HTTPSPort": 443,
                    "OriginProtocolPolicy": "http-only",
                    "OriginSslProtocols": {"Quantity": 1, "Items": ["TLSv1.2"]},
                },
            }
        ],
    },
    "DefaultCacheBehavior": {
        "TargetOriginId": "s3-website-origin",
        "ViewerProtocolPolicy": "redirect-to-https",
        "AllowedMethods": {
            "Quantity": 2,
            "Items": ["GET", "HEAD"],
            "CachedMethods": {"Quantity": 2, "Items": ["GET", "HEAD"]},
        },
        "Compress": True,
        "ForwardedValues": {"QueryString": False, "Cookies": {"Forward": "none"}},
        "MinTTL": 0,
    },
    "CustomErrorResponses": {
        "Quantity": 2,
        "Items": [
            {"ErrorCode": 403, "ResponseCode": "200", "ResponsePagePath": "/index.html"},
            {"ErrorCode": 404, "ResponseCode": "200", "ResponsePagePath": "/index.html"},
        ],
    },
    "PriceClass": "PriceClass_100",
    "ViewerCertificate": {"CloudFrontDefaultCertificate": True},
}
with open(out, "w", encoding="utf-8") as f:
    json.dump(cfg, f)
PY

  CREATE_OUT="$(aws cloudfront create-distribution --distribution-config file://"$TMP_DIST_CONFIG" --output json)"
  rm -f "$TMP_DIST_CONFIG"
  CLOUDFRONT_DISTRIBUTION_ID="$(
    python3 -c 'import json,sys; print(json.loads(sys.argv[1])["Distribution"]["Id"])' "$CREATE_OUT"
  )"
  CLOUDFRONT_DOMAIN_NAME="$(
    python3 -c 'import json,sys; print(json.loads(sys.argv[1])["Distribution"]["DomainName"])' "$CREATE_OUT"
  )"
  echo "Created distribution: $CLOUDFRONT_DISTRIBUTION_ID"
  echo "Domain: https://$CLOUDFRONT_DOMAIN_NAME"
  echo "Add to $ENV_FILE for future deploys: CLOUDFRONT_DISTRIBUTION_ID=$CLOUDFRONT_DISTRIBUTION_ID"
else
  echo "Invalidating existing CloudFront distribution..."
  aws cloudfront create-invalidation \
    --distribution-id "$CLOUDFRONT_DISTRIBUTION_ID" \
    --paths "/*" >/dev/null
  echo "Invalidation submitted: $CLOUDFRONT_DISTRIBUTION_ID"
fi

echo "Frontend deployment complete."
