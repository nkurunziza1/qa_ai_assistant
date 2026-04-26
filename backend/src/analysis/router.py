import json
from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse

from src.analysis.schemas import AnalysisListItem, AnalysisResponse, FollowUpRequest, FollowUpResponse
from src.analysis.service import (
    add_followup_message,
    add_followup_message_stream,
    analyze_project,
    analyze_project_stream,
    backfill_analyses_commit_messages,
    get_analysis_by_id,
    list_analyses,
)
from src.auth.clerk import get_current_user
from src.db.mongo import get_db
from src.projects.service import get_project

router = APIRouter(prefix="/analysis", tags=["analysis"])


def _to_response(doc: dict) -> AnalysisResponse:
    return AnalysisResponse(
        id=str(doc["_id"]),
        project_id=doc["project_id"],
        commit_sha=doc["commit_sha"],
        commit_message=str(doc.get("commit_message") or ""),
        risk_level=doc["risk_level"],
        affected_features=doc["affected_features"],
        ui_navigation_steps=doc["ui_navigation_steps"],
        api_test_steps=doc["api_test_steps"],
        tester_roadmap=list(doc.get("tester_roadmap") or []),
        guide_offer=str(doc.get("guide_offer") or ""),
        chat_messages=doc.get("chat_messages", []),
        created_at=doc["created_at"],
        generation_status=doc.get("generation_status"),
    )


def _response_json_dict(doc: dict) -> dict:
    return json.loads(_to_response(doc).model_dump_json())


async def _analysis_stream_body(project: dict, github_token: str) -> AsyncIterator[bytes]:
    async for event in analyze_project_stream(project=project, github_token=github_token):
        if event.get("type") in ("complete", "existing"):
            event = {**event, "analysis": _response_json_dict(event["analysis"])}
        yield f"data: {json.dumps(event)}\n\n".encode()


async def _followup_stream_body(project_id: str, analysis_id: str, message: str) -> AsyncIterator[bytes]:
    async for event in add_followup_message_stream(project_id, analysis_id, message):
        yield f"data: {json.dumps(event)}\n\n".encode()


@router.post("/{project_id}", response_model=AnalysisResponse)
async def get_analysis(project_id: str, user: dict = Depends(get_current_user)) -> AnalysisResponse:
    project = await get_project(project_id, user["sub"])
    db = get_db()
    token_doc = await db["github_tokens"].find_one({"user_id": user["sub"]})
    if not token_doc:
        raise HTTPException(status_code=400, detail="GitHub account not connected")
    doc = await analyze_project(project=project, github_token=token_doc["token"])
    await backfill_analyses_commit_messages([doc], project["repo_full_name"], token_doc["token"])
    return _to_response(doc)


@router.post("/{project_id}/stream-generate")
async def stream_generate_analysis(
    project_id: str,
    user: dict = Depends(get_current_user),
) -> StreamingResponse:
    project = await get_project(project_id, user["sub"])
    db = get_db()
    token_doc = await db["github_tokens"].find_one({"user_id": user["sub"]})
    if not token_doc:
        raise HTTPException(status_code=400, detail="GitHub account not connected")
    return StreamingResponse(
        _analysis_stream_body(project, token_doc["token"]),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/{project_id}", response_model=list[AnalysisListItem])
async def list_project_analyses(project_id: str, user: dict = Depends(get_current_user)) -> list[AnalysisListItem]:
    project = await get_project(project_id, user["sub"])
    docs = await list_analyses(project_id)
    db = get_db()
    token_doc = await db["github_tokens"].find_one({"user_id": user["sub"]})
    if token_doc and docs:
        await backfill_analyses_commit_messages(docs, project["repo_full_name"], token_doc["token"])
    return [
        AnalysisListItem(
            id=str(item["_id"]),
            project_id=item["project_id"],
            commit_sha=item["commit_sha"],
            commit_message=str(item.get("commit_message") or ""),
            created_at=item["created_at"],
            generation_status=item.get("generation_status"),
        )
        for item in docs
    ]


@router.get("/{project_id}/{analysis_id}", response_model=AnalysisResponse)
async def get_project_analysis(project_id: str, analysis_id: str, user: dict = Depends(get_current_user)) -> AnalysisResponse:
    project = await get_project(project_id, user["sub"])
    doc = await get_analysis_by_id(analysis_id, project_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Analysis not found")
    db = get_db()
    token_doc = await db["github_tokens"].find_one({"user_id": user["sub"]})
    if token_doc:
        await backfill_analyses_commit_messages([doc], project["repo_full_name"], token_doc["token"])
    return _to_response(doc)


@router.post("/{project_id}/{analysis_id}/follow-up/stream")
async def analysis_follow_up_stream(
    project_id: str,
    analysis_id: str,
    payload: FollowUpRequest,
    user: dict = Depends(get_current_user),
) -> StreamingResponse:
    msg = payload.message.strip()
    if not msg:
        raise HTTPException(status_code=400, detail="Message required")
    await get_project(project_id, user["sub"])
    return StreamingResponse(
        _followup_stream_body(project_id, analysis_id, msg),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/{project_id}/{analysis_id}/follow-up", response_model=FollowUpResponse)
async def analysis_follow_up(
    project_id: str,
    analysis_id: str,
    payload: FollowUpRequest,
    user: dict = Depends(get_current_user),
) -> FollowUpResponse:
    await get_project(project_id, user["sub"])
    result = await add_followup_message(project_id=project_id, analysis_id=analysis_id, message=payload.message.strip())
    if not result:
        raise HTTPException(status_code=404, detail="Analysis not found")
    user_message, assistant_message = result
    return FollowUpResponse(user_message=user_message, assistant_message=assistant_message)
