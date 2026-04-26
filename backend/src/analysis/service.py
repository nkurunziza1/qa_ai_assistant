import asyncio
import json
from collections.abc import AsyncIterator
from datetime import datetime, timezone

from bson import ObjectId

from src.agents.analysis_agent import (
    answer_analysis_followup,
    answer_analysis_followup_stream,
    generate_manual_test_analysis,
    generate_manual_test_analysis_stream,
)
from src.commits.service import (
    fetch_files,
    fetch_full_repository,
    get_changed_files,
    get_commit_message_for_sha,
    get_latest_commit_info,
)
from src.db.mongo import get_db
from src.rag.service import upsert_chunks
from src.tools.code_tools import extract_api_routes, search_similar_code


def _normalize_str_list(raw: object) -> list[str]:
    if not isinstance(raw, list):
        return []
    return [str(x).strip() for x in raw if str(x).strip()]


def _normalize_risk(raw: str | None) -> str:
    if not raw:
        return "medium"
    value = raw.strip().lower()
    if value in {"high", "medium", "low"}:
        return value
    return "medium"


def _flatten_manual_steps(ai_output: dict) -> list[str]:
    manual = ai_output.get("manual_test_scenarios", [])
    if not isinstance(manual, list):
        return ai_output.get("ui_navigation_steps", [])
    steps: list[str] = []
    for scenario in manual:
        if not isinstance(scenario, dict):
            continue
        title = scenario.get("title")
        scenario_steps = scenario.get("steps", [])
        expected = scenario.get("expected_result")
        if title:
            steps.append(f"Scenario: {title}")
        for idx, step in enumerate(scenario_steps, start=1):
            steps.append(f"{idx}. {step}")
        if expected:
            steps.append(f"Expected: {expected}")
    return steps


def _flatten_api_steps(ai_output: dict) -> list[str]:
    api = ai_output.get("api_test_scenarios", [])
    if not isinstance(api, list):
        return ai_output.get("api_test_steps", [])
    steps: list[str] = []
    for scenario in api:
        if not isinstance(scenario, dict):
            continue
        method = scenario.get("method", "METHOD")
        endpoint = scenario.get("endpoint", "endpoint")
        steps.append(f"{method} {endpoint}")
        for idx, step in enumerate(scenario.get("steps", []), start=1):
            steps.append(f"{idx}. {step}")
        expected = scenario.get("expected_result")
        if expected:
            steps.append(f"Expected: {expected}")
    return steps


async def get_latest_analysis(project_id: str) -> dict | None:
    db = get_db()
    return await db["analyses"].find_one({"project_id": project_id}, sort=[("created_at", -1)])


async def list_analyses(project_id: str) -> list[dict]:
    db = get_db()
    cursor = db["analyses"].find({"project_id": project_id}).sort("created_at", -1)
    return [item async for item in cursor]


async def get_analysis_by_id(analysis_id: str, project_id: str) -> dict | None:
    db = get_db()
    try:
        object_id = ObjectId(analysis_id)
    except Exception:
        return None
    return await db["analyses"].find_one({"_id": object_id, "project_id": project_id})


async def backfill_analyses_commit_messages(
    docs: list[dict],
    repo_full_name: str,
    github_token: str,
) -> None:
    """Fetch first-line commit subject from GitHub when missing (e.g. legacy analyses); persists to Mongo."""
    if not docs:
        return
    sem = asyncio.Semaphore(8)
    db = get_db()

    async def one(doc: dict) -> None:
        if str(doc.get("commit_message") or "").strip():
            return
        sha = doc.get("commit_sha")
        if not sha or not isinstance(sha, str):
            return
        async with sem:
            try:
                msg = await get_commit_message_for_sha(repo_full_name, sha, github_token)
            except Exception:
                return
        try:
            await db["analyses"].update_one(
                {"_id": doc["_id"]},
                {"$set": {"commit_message": msg}},
            )
        except Exception:
            return
        doc["commit_message"] = msg

    await asyncio.gather(*(one(d) for d in docs))


async def add_followup_message(project_id: str, analysis_id: str, message: str) -> tuple[dict, dict] | None:
    db = get_db()
    analysis = await get_analysis_by_id(analysis_id, project_id)
    if not analysis:
        return None

    now = datetime.now(timezone.utc)
    user_message = {"role": "user", "content": message, "created_at": now.isoformat()}
    history = analysis.get("chat_messages", [])
    plan_summary = {
        "risk_level": analysis.get("risk_level"),
        "affected_features": analysis.get("affected_features", []),
        "ui_navigation_steps": analysis.get("ui_navigation_steps", []),
        "api_test_steps": analysis.get("api_test_steps", []),
        "tester_roadmap": analysis.get("tester_roadmap", []),
        "guide_offer": analysis.get("guide_offer", ""),
    }
    is_first_followup = len(history) == 0
    assistant_text = await answer_analysis_followup(
        plan_summary=plan_summary,
        history=history,
        user_message=message,
        is_first_followup=is_first_followup,
    )
    assistant_message = {"role": "assistant", "content": assistant_text, "created_at": datetime.now(timezone.utc).isoformat()}

    await db["analyses"].update_one(
        {"_id": analysis["_id"], "project_id": project_id},
        {"$push": {"chat_messages": {"$each": [user_message, assistant_message]}}},
    )
    return user_message, assistant_message


async def analyze_project(project: dict, github_token: str) -> dict:
    db = get_db()
    project_id = str(project["_id"])
    latest_commit, commit_message = await get_latest_commit_info(project["repo_full_name"], project["branch"], github_token)
    if project.get("last_analyzed_commit") == latest_commit:
        existing = await db["analyses"].find_one({"project_id": project_id, "commit_sha": latest_commit})
        if existing:
            return existing

    last_commit = project.get("last_analyzed_commit")
    is_first_analysis = last_commit is None
    if last_commit:
        changed_files = await get_changed_files(project["repo_full_name"], last_commit, latest_commit, github_token)
        changed_file_docs = await fetch_files(project["repo_full_name"], latest_commit, github_token, changed_files) if changed_files else []
    else:
        # First run: there is no base commit, so a "diff" would be empty and the model would only see RAG snippets.
        # Load a full text snapshot from GitHub for the selected branch (same source as indexing).
        changed_file_docs = await fetch_full_repository(
            repo_full_name=project["repo_full_name"],
            branch=project["branch"],
            token=github_token,
        )
        changed_files = [item["path"] for item in changed_file_docs]
    if changed_file_docs:
        await upsert_chunks(project_id=project_id, files=changed_file_docs)

    query = "Summarize impacted user flows and API contracts based on changed code."
    related_context = await search_similar_code(project_id=project_id, query=query, limit=8)
    api_routes = extract_api_routes(changed_file_docs)
    ai_output = await generate_manual_test_analysis(
        repo_full_name=project["repo_full_name"],
        branch=project["branch"],
        commit_sha=latest_commit,
        changed_files=changed_files,
        related_context=related_context,
        api_routes=api_routes,
        is_first_analysis=is_first_analysis,
    )

    analysis_doc = {
        "project_id": project_id,
        "commit_sha": latest_commit,
        "commit_message": commit_message,
        "risk_level": _normalize_risk(ai_output.get("risk") or ai_output.get("risk_level")),
        "affected_features": ai_output.get("affected_features", []),
        "ui_navigation_steps": _flatten_manual_steps(ai_output),
        "api_test_steps": _flatten_api_steps(ai_output),
        "tester_roadmap": _normalize_str_list(ai_output.get("tester_roadmap")),
        "guide_offer": str(ai_output.get("guide_offer") or "").strip(),
        "chat_messages": [],
        "created_at": datetime.now(timezone.utc),
    }
    insert_result = await db["analyses"].insert_one(analysis_doc)
    analysis_doc["_id"] = insert_result.inserted_id
    await db["projects"].update_one(
        {"_id": ObjectId(project_id)},
        {"$set": {"last_analyzed_commit": latest_commit}},
    )
    return analysis_doc


async def analyze_project_stream(project: dict, github_token: str) -> AsyncIterator[dict]:
    db = get_db()
    project_id = str(project["_id"])
    yield {"type": "status", "phase": "github", "message": "Fetching latest commit…"}
    latest_commit, commit_message = await get_latest_commit_info(
        project["repo_full_name"], project["branch"], github_token
    )
    if project.get("last_analyzed_commit") == latest_commit:
        existing = await db["analyses"].find_one(
            {"project_id": project_id, "commit_sha": latest_commit},
        )
        if existing:
            if existing.get("generation_status") == "streaming":
                await db["analyses"].delete_one({"_id": existing["_id"]})
            else:
                yield {"type": "existing", "analysis": existing}
                return

    last_commit = project.get("last_analyzed_commit")
    is_first_analysis = last_commit is None

    yield {"type": "status", "phase": "changes", "message": "Loading code changes…"}
    if last_commit:
        changed_files = await get_changed_files(
            project["repo_full_name"], last_commit, latest_commit, github_token
        )
        changed_file_docs = (
            await fetch_files(
                project["repo_full_name"], latest_commit, github_token, changed_files
            )
            if changed_files
            else []
        )
    else:
        changed_file_docs = await fetch_full_repository(
            repo_full_name=project["repo_full_name"],
            branch=project["branch"],
            token=github_token,
        )
        changed_files = [item["path"] for item in changed_file_docs]

    yield {"type": "status", "phase": "index", "message": "Updating search index…"}
    if changed_file_docs:
        await upsert_chunks(project_id=project_id, files=changed_file_docs)

    query = "Summarize impacted user flows and API contracts based on changed code."
    related_context = await search_similar_code(project_id=project_id, query=query, limit=8)
    api_routes = extract_api_routes(changed_file_docs)

    yield {"type": "status", "phase": "model", "message": "Generating manual test plan…"}
    now = datetime.now(timezone.utc)
    pending_doc = {
        "project_id": project_id,
        "commit_sha": latest_commit,
        "commit_message": commit_message,
        "risk_level": "low",
        "affected_features": [],
        "ui_navigation_steps": [],
        "api_test_steps": [],
        "tester_roadmap": [],
        "guide_offer": "",
        "chat_messages": [],
        "created_at": now,
        "generation_status": "streaming",
    }
    insert_result = await db["analyses"].insert_one(pending_doc)
    oid = insert_result.inserted_id
    yield {
        "type": "started",
        "analysis_id": str(oid),
        "commit_sha": latest_commit,
        "commit_message": commit_message,
    }

    collected: list[str] = []
    try:
        async for piece in generate_manual_test_analysis_stream(
            repo_full_name=project["repo_full_name"],
            branch=project["branch"],
            commit_sha=latest_commit,
            changed_files=changed_files,
            related_context=related_context,
            api_routes=api_routes,
            is_first_analysis=is_first_analysis,
        ):
            collected.append(piece)
            yield {"type": "delta", "text": piece}
        raw = "".join(collected)
        ai_output = json.loads(raw)
    except Exception as exc:
        await db["analyses"].delete_one({"_id": oid})
        yield {"type": "error", "message": str(exc) or "Generation failed"}
        return

    update_fields = {
        "risk_level": _normalize_risk(ai_output.get("risk") or ai_output.get("risk_level")),
        "affected_features": ai_output.get("affected_features", []),
        "ui_navigation_steps": _flatten_manual_steps(ai_output),
        "api_test_steps": _flatten_api_steps(ai_output),
        "tester_roadmap": _normalize_str_list(ai_output.get("tester_roadmap")),
        "guide_offer": str(ai_output.get("guide_offer") or "").strip(),
    }
    await db["analyses"].update_one(
        {"_id": oid},
        {"$set": update_fields, "$unset": {"generation_status": ""}},
    )
    await db["projects"].update_one(
        {"_id": ObjectId(project_id)},
        {"$set": {"last_analyzed_commit": latest_commit}},
    )

    final = await get_analysis_by_id(str(oid), project_id)
    if not final:
        yield {"type": "error", "message": "Analysis record missing after save"}
        return
    yield {"type": "complete", "analysis": final}


async def add_followup_message_stream(
    project_id: str,
    analysis_id: str,
    message: str,
) -> AsyncIterator[dict]:
    db = get_db()
    analysis = await get_analysis_by_id(analysis_id, project_id)
    if not analysis:
        yield {"type": "error", "message": "Analysis not found"}
        return
    if analysis.get("generation_status") == "streaming":
        yield {"type": "error", "message": "Wait until the plan finishes generating."}
        return

    prior = list(analysis.get("chat_messages") or [])
    is_first_followup = len(prior) == 0
    now = datetime.now(timezone.utc)
    user_message = {"role": "user", "content": message, "created_at": now.isoformat()}
    await db["analyses"].update_one(
        {"_id": analysis["_id"], "project_id": project_id},
        {"$push": {"chat_messages": user_message}},
    )
    yield {"type": "user", "message": user_message}

    plan_summary = {
        "risk_level": analysis.get("risk_level"),
        "affected_features": analysis.get("affected_features", []),
        "ui_navigation_steps": analysis.get("ui_navigation_steps", []),
        "api_test_steps": analysis.get("api_test_steps", []),
        "tester_roadmap": analysis.get("tester_roadmap", []),
        "guide_offer": analysis.get("guide_offer", ""),
    }
    pieces: list[str] = []
    async for delta in answer_analysis_followup_stream(
        plan_summary=plan_summary,
        history=prior,
        user_message=message,
        is_first_followup=is_first_followup,
    ):
        pieces.append(delta)
        yield {"type": "delta", "text": delta}

    full = "".join(pieces).strip()
    assistant_message = {
        "role": "assistant",
        "content": full,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db["analyses"].update_one(
        {"_id": analysis["_id"], "project_id": project_id},
        {"$push": {"chat_messages": assistant_message}},
    )
    yield {"type": "complete", "assistant_message": assistant_message}
