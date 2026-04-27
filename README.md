# Manual Test Navigator - Technical Documentation

## 1) Project Overview

Manual Test Navigator is a full-stack QA assistant that analyzes repository changes and generates manual end-to-end test guidance for human testers.

Core outcomes:
- Identify impacted features from recent code changes.
- Estimate risk level (low/medium/high).
- Produce practical UI navigation checks and API test steps.
- Support follow-up QA chat per generated analysis.

The platform is **AI-assisted with retrieval** (RAG) and streaming UX. It is not yet a fully autonomous tool-calling agent loop.

## 2) High-Level Architecture

- **Frontend**: React + Vite + Tailwind + Clerk auth.
- **Backend**: FastAPI + MongoDB Atlas + OpenAI-compatible API.
- **Integrations**:
  - GitHub OAuth (repo + branch discovery and commit/file access).
  - Clerk JWT authentication.
  - OpenAI/OpenRouter for analysis generation and follow-up answers.
  - AWS deployment (App Runner for backend image, S3 + CloudFront for frontend).

Data flow:
1. User signs in (Clerk) and connects GitHub.
2. User creates a project (`repo_full_name` + `branch`).
3. Backend fetches code/commit context, runs retrieval, and sends prompt to LLM.
4. Analysis is stored in MongoDB and shown in UI.
5. Follow-up questions are appended to chat history and answered by LLM.

## 3) Repository Structure

```text
manual-test-navigator/
  backend/
    src/
      analysis/
      agents/
      auth/
      commits/
      config/
      db/
      github/
      projects/
      rag/
      tools/
  frontend/
    src/
      components/
      lib/
      pages/
  deploy/
  scripts/
  Dockerfile
```

## 4) Backend Design

### 4.1 FastAPI App Setup

Main entrypoint: `backend/src/main.py`
- Creates app with startup/shutdown lifespan hooks.
- Connects/disconnects MongoDB on app lifecycle.
- Configures CORS from `CORS_ORIGINS`.
- Mounts routers under `API_PREFIX`:
  - `/github`
  - `/projects`
  - `/analysis`
- Optional SPA serving from `frontend/dist` when bundled in container.

### 4.2 Configuration Model

Settings file: `backend/src/config/settings.py`

Important environment variables:
- `APP_NAME`, `APP_ENV`, `API_PREFIX`, `CORS_ORIGINS`
- `MONGODB_URI`, `MONGODB_DB`, `MONGODB_VECTOR_INDEX`
- `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_CHAT_MODEL`, `OPENAI_EMBEDDING_MODEL`
- `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_OAUTH_REDIRECT_URI`, `GITHUB_APP_BASE_URL`
- `CLERK_SECRET_KEY`, `CLERK_JWKS_URL`, `SKIP_CLERK_JWT_VERIFY`

### 4.3 Authentication

- Frontend authenticates users via Clerk.
- Backend uses Clerk verification (`auth/clerk.py`) and exposes `get_current_user` dependency.
- Most API routes require authenticated user context.

### 4.4 GitHub Integration

Router: `backend/src/github/router.py`
- `GET /api/github/oauth/url`
- `GET /api/github/oauth/callback`
- `GET /api/github/repos`
- `GET /api/github/repos/{full_name}/branches`

Access token is stored per user in `github_tokens` collection.

### 4.5 Project Lifecycle

Router: `backend/src/projects/router.py`
- `POST /api/projects` creates a project.
- `GET /api/projects` lists user projects.

On project creation, background indexing is triggered (`run_initial_indexing`) to precompute retrieval chunks.

### 4.6 Analysis Generation

Router: `backend/src/analysis/router.py`
- `POST /api/analysis/{project_id}` (non-streaming generation)
- `POST /api/analysis/{project_id}/stream-generate` (SSE streaming)
- `GET /api/analysis/{project_id}` (list)
- `GET /api/analysis/{project_id}/{analysis_id}` (detail)
- Follow-up:
  - `POST /api/analysis/{project_id}/{analysis_id}/follow-up`
  - `POST /api/analysis/{project_id}/{analysis_id}/follow-up/stream`

Service file: `backend/src/analysis/service.py`
- Orchestrates commit/file context extraction.
- Uses retrieval to enrich prompt context.
- Calls analysis generation functions and persists result in MongoDB.

Agent file: `backend/src/agents/analysis_agent.py`
- Defines prompts and output schema constraints.
- Calls model with JSON output mode for structured analysis.
- Supports streaming deltas for better UX.

## 5) AI/RAG Implementation

### 5.1 Retrieval Components

- `rag/chunking.py`: repository content chunking.
- `rag/embeddings.py`: embedding generation.
- `rag/service.py`: upsert/search in vector-capable MongoDB collection.
- `tools/code_tools.py`: helper extraction:
  - `search_similar_code(...)`
  - `extract_api_routes(...)`

### 5.2 Prompt Strategy

Prompt includes:
- Repository and branch metadata.
- Commit SHA + changed files.
- Related context retrieved via semantic search.
- Extracted API routes.
- Instruction for strict JSON schema.

Outputs include:
- `risk_level`
- `affected_features`
- `ui_navigation_steps`
- `api_test_steps`
- optional onboarding fields (`tester_roadmap`, `guide_offer`)

### 5.3 Agentic Maturity Note

Current implementation is an orchestrated LLM pipeline (AI + RAG), not a full autonomous tool-calling loop. Tool names are provided as context, but runtime tool selection is backend-driven rather than model-decided in iterative planning cycles.

## 6) Data Model (MongoDB)

Main collections:
- `projects`
  - user ownership, repo_full_name, branch, indexing status.
- `github_tokens`
  - user_id -> GitHub OAuth token.
- `analyses`
  - project_id, commit_sha, commit_message, risk/features/steps, chat_messages, timestamps.
- retrieval/vector collection (configured via `MONGODB_VECTOR_INDEX`)
  - chunk text + metadata + embeddings.

## 7) Frontend Design

- React app with route-based project and analysis pages.
- Clerk-authenticated requests via bearer token.
- API base URL:
  - `VITE_API_BASE_URL` in production.
  - fallback `/api` in development.
- Streaming UX:
  - server-sent events for generation and follow-up responses.
- Sidebar + analysis view optimized for QA workflow navigation.

## 8) Deployment

### 8.1 Backend/Full Stack Container (AWS App Runner)

Files:
- `Dockerfile`
- `scripts/deploy_aws_apprunner.sh`
- `deploy/aws.apprunner.env.example`

Flow:
1. Build frontend and backend image.
2. Push image to ECR.
3. Create/update App Runner service.
4. Pass runtime env vars into service configuration.

### 8.2 Frontend Static Hosting (S3 + CloudFront)

Files:
- `scripts/deploy_frontend_s3_cloudfront.sh`
- `deploy/aws.frontend.env.example`

Flow:
1. Build frontend with production env.
2. Upload `dist/` to S3.
3. Configure SPA fallback.
4. Create or invalidate CloudFront distribution.

## 9) Security and Secrets Handling

Key practices:
- Do not commit real env files (`.env`, deploy `aws.*` files).
- Keep only placeholder templates if needed (`*.example`) where policy allows.
- Rotate leaked credentials immediately.
- Ensure `CORS_ORIGINS` exactly matches frontend origin(s), including `https://` scheme.
- Restrict OAuth redirect URLs and Clerk allowed origins to production domains.

Recommended minimum:
- Separate dev/stage/prod secrets.
- Use AWS Secrets Manager or Parameter Store for production.
- Avoid embedding long-lived tokens in source-controlled files.

## 10) Observability and Operations

Recommended operational checks:
- `/health` endpoint for service liveness.
- App Runner logs for API/runtime failures.
- Frontend CloudFront error rate monitoring.
- Database indexing metrics for retrieval latency.
- Alerting on repeated analysis generation failures.

## 11) Local Development

Prerequisites:
- Python 3.11+, Node 20+, MongoDB Atlas access, Clerk app, GitHub OAuth app.

Basic flow:
1. Configure `backend/.env` and `frontend/.env`.
2. Run backend (`uvicorn src.main:app --reload --port 8000`).
3. Run frontend (`npm run dev` in `frontend/`).
4. Open UI and authenticate with Clerk.

## 12) Known Limitations

- Not fully autonomous tool-calling agent loop yet.
- Quality depends on available code context and retrieval quality.
- Requires valid OAuth/auth configuration across GitHub + Clerk + CORS.
- Commit-message backfill and token dependencies can fail if GitHub token is absent/expired.

## 13) Suggested Roadmap

1. Add model function-calling with bounded tool loop (true agentic progression).
2. Add test coverage for routers/services and critical parser/normalizer logic.
3. Add role-based access and audit logging for enterprise use.
4. Introduce background job queue for heavy indexing and analysis workloads.
5. Add structured tracing for each analysis run (inputs, retrieval hits, model latency).

---

For product demo framing:
- Present as a production-ready AI QA assistant with RAG and streaming.
- Explain that full agentic autonomy is a planned enhancement, not a current claim.
