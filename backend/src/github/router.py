from fastapi import APIRouter, Depends, HTTPException, Query

from src.auth.clerk import get_current_user
from src.db.mongo import get_db
from src.github.schemas import GitHubAuthUrlResponse, GitHubBranch, GitHubRepo
from src.github.service import build_oauth_url, exchange_code_for_token, github_get

router = APIRouter(prefix="/github", tags=["github"])


@router.get("/oauth/url", response_model=GitHubAuthUrlResponse)
async def get_oauth_url(user: dict = Depends(get_current_user)) -> GitHubAuthUrlResponse:
    state = user.get("sub", "anonymous")
    return GitHubAuthUrlResponse(url=build_oauth_url(state=state))


@router.get("/oauth/callback")
async def oauth_callback(
    code: str = Query(...),
    state: str = Query(...),
):
    token = await exchange_code_for_token(code=code)
    db = get_db()
    await db["github_tokens"].update_one({"user_id": state}, {"$set": {"token": token}}, upsert=True)
    return {"success": True, "user_id": state}


async def _get_token(user_id: str) -> str:
    db = get_db()
    token_doc = await db["github_tokens"].find_one({"user_id": user_id})
    if not token_doc:
        raise HTTPException(status_code=400, detail="GitHub account not connected")
    return token_doc["token"]


@router.get("/repos", response_model=list[GitHubRepo])
async def list_repos(user: dict = Depends(get_current_user)):
    token = await _get_token(user["sub"])
    data = await github_get("/user/repos", token, params={"per_page": 100, "sort": "updated"})
    return [
        GitHubRepo(
            id=item["id"],
            name=item["name"],
            full_name=item["full_name"],
            private=item["private"],
        )
        for item in data
    ]


@router.get("/repos/{full_name:path}/branches", response_model=list[GitHubBranch])
async def list_branches(full_name: str, user: dict = Depends(get_current_user)):
    token = await _get_token(user["sub"])
    data = await github_get(f"/repos/{full_name}/branches", token, params={"per_page": 100})
    return [GitHubBranch(name=item["name"]) for item in data]
