from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status

from src.auth.clerk import get_current_user
from src.db.mongo import get_db
from src.projects.schemas import CreateProjectRequest, ProjectResponse
from src.projects.service import create_project, list_projects, run_initial_indexing

router = APIRouter(prefix="/projects", tags=["projects"])


def _to_response(doc: dict) -> ProjectResponse:
    return ProjectResponse(
        id=str(doc["_id"]),
        name=doc["name"],
        repo_full_name=doc["repo_full_name"],
        branch=doc["branch"],
        indexed=doc.get("indexed", False),
        last_analyzed_commit=doc.get("last_analyzed_commit"),
        created_at=doc["created_at"],
    )


async def _get_github_token(user_id: str) -> str:
    db = get_db()
    token_doc = await db["github_tokens"].find_one({"user_id": user_id})
    if not token_doc:
        raise HTTPException(status_code=400, detail="Connect GitHub first")
    return token_doc["token"]


@router.post("", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
async def create_project_endpoint(
    payload: CreateProjectRequest,
    background_tasks: BackgroundTasks,
    user: dict = Depends(get_current_user),
) -> ProjectResponse:
    token = await _get_github_token(user["sub"])
    doc = await create_project(user_id=user["sub"], name=payload.name, repo_full_name=payload.repo_full_name, branch=payload.branch)
    background_tasks.add_task(run_initial_indexing, str(doc["_id"]), payload.repo_full_name, payload.branch, token)
    return _to_response(doc)


@router.get("", response_model=list[ProjectResponse])
async def list_projects_endpoint(user: dict = Depends(get_current_user)) -> list[ProjectResponse]:
    docs = await list_projects(user["sub"])
    return [_to_response(item) for item in docs]
