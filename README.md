# Manual Test Navigator

Full-stack AI-powered system that analyzes GitHub branch changes and generates manual end-to-end test scenarios (UI navigation + API test steps).

## Tech

- Backend: FastAPI + MongoDB Atlas + OpenAI
- Frontend: React + Tailwind + Clerk
- GitHub: OAuth + repository/branch selection

## Structure

```
manual-test-navigator/
  backend/
  frontend/
```

## Quick start

1. Configure environment files from `.env.example` in both backend and frontend.
2. Run backend on port `8000`.
3. Run frontend on port `5174`.

Detailed run instructions are included in this chat response.

## Docker

Build and run a production container locally:

```bash
docker build -t manual-test-navigator .
docker run --rm -p 8000:8000 --env-file backend/.env manual-test-navigator
```

The container builds the frontend and serves both:
- UI at `http://localhost:8000`
- API at `http://localhost:8000/api`

## AWS deployment (ECR + App Runner)

This repository is ready for AWS container deployment using:
- `Dockerfile` at repo root
- `scripts/deploy_aws_apprunner.sh` for build + push + deploy
- `deploy/aws.apprunner.env.example` as deployment/env template

### One-time setup

1. Create `deploy/aws.apprunner.env` from `deploy/aws.apprunner.env.example`.
2. Fill all required values, especially:
   - `AWS_REGION`, `AWS_ACCOUNT_ID`
   - `APP_RUNNER_ECR_ACCESS_ROLE_ARN`
   - application secrets (`OPENAI_API_KEY`, `GITHUB_CLIENT_SECRET`, etc.)
3. Ensure your AWS CLI is authenticated and Docker is running.

### Deploy

```bash
./scripts/deploy_aws_apprunner.sh
```

Or pass a custom env file:

```bash
./scripts/deploy_aws_apprunner.sh ./deploy/aws.apprunner.env
```

What the script does:
- ensures the ECR repository exists
- builds and pushes the Docker image
- creates App Runner service (first run) or updates it (next runs)

## Frontend deployment (S3 + CloudFront)

Frontend can be hosted separately on S3 with CloudFront distribution:
- `scripts/deploy_frontend_s3_cloudfront.sh`
- `deploy/aws.frontend.env.example`

### One-time setup

1. Create env file:
   - `cp deploy/aws.frontend.env.example deploy/aws.frontend.env`
2. Set:
   - `AWS_REGION`
   - `FRONTEND_BUCKET_NAME`
   - `VITE_API_BASE_URL` (your App Runner API URL, e.g. `https://<service>.<region>.awsapprunner.com/api`)
   - `VITE_CLERK_PUBLISHABLE_KEY`
3. Optional:
   - set `CLOUDFRONT_DISTRIBUTION_ID` if you already have a distribution.
   - leave empty on first run to auto-create one.

### Deploy frontend

```bash
./scripts/deploy_frontend_s3_cloudfront.sh
```

What it does:
- builds Vite frontend for production
- syncs `frontend/dist` to S3 bucket
- sets SPA website routing (`index.html` fallback)
- creates CloudFront distribution (if missing) or invalidates existing one
