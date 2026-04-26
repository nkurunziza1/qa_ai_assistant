from datetime import datetime, timezone

from bson import ObjectId

from src.commits.service import fetch_full_repository
from src.db.mongo import get_db
from src.rag.service import upsert_chunks


async def create_project(user_id: str, name: str, repo_full_name: str, branch: str) -> dict:
    db = get_db()
    now = datetime.now(timezone.utc)
    document = {
        "user_id": user_id,
        "name": name,
        "repo_full_name": repo_full_name,
        "branch": branch,
        "indexed": False,
        "last_analyzed_commit": None,
        "created_at": now,
    }
    result = await db["projects"].insert_one(document)
    document["_id"] = result.inserted_id
    return document


async def list_projects(user_id: str) -> list[dict]:
    db = get_db()
    items = db["projects"].find({"user_id": user_id}).sort("created_at", -1)
    return [doc async for doc in items]


async def get_project(project_id: str, user_id: str) -> dict:
    db = get_db()
    doc = await db["projects"].find_one({"_id": ObjectId(project_id), "user_id": user_id})
    if not doc:
        raise ValueError("Project not found")
    return doc


async def run_initial_indexing(project_id: str, repo_full_name: str, branch: str, token: str) -> None:
    db = get_db()
    files = await fetch_full_repository(repo_full_name=repo_full_name, branch=branch, token=token)
    await upsert_chunks(project_id=project_id, files=files)
    await db["projects"].update_one({"_id": ObjectId(project_id)}, {"$set": {"indexed": True}})
