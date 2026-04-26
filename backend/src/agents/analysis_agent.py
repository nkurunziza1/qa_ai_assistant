import json
from collections.abc import AsyncIterator
from datetime import datetime, timezone

from openai import AsyncOpenAI

from src.config.settings import get_settings


def create_client() -> AsyncOpenAI:
    settings = get_settings()
    return AsyncOpenAI(api_key=settings.openai_api_key, base_url=settings.openai_base_url)


def now_utc_iso() -> str:

    return datetime.now(timezone.utc).isoformat()


def manual_analysis_prompts(
    repo_full_name: str,
    branch: str,
    commit_sha: str,
    changed_files: list[str],
    related_context: list[dict],
    api_routes: list[str],
    *,
    is_first_analysis: bool = False,
) -> tuple[str, str]:
    current_time = now_utc_iso()
    first_time_block = ""
    if is_first_analysis:
        first_time_block = (
            "\nSPECIAL CASE — FIRST ANALYSIS FOR THIS PROJECT:\n"
            "The tester is seeing this plan for the first time. Add a clear, friendly onboarding path.\n"
            "- Fill `tester_roadmap` with 5–8 items that read like a simple flow chart top-to-bottom.\n"
            "  Each item is ONE stage of how to use this document (not app feature steps).\n"
            "  Use the arrow character → inside a line to show micro-flow when helpful, e.g.\n"
            '  "1. Skim risk → note HIGH areas first" or "4. Pick one UI scenario → execute in order".\n'
            "- Number each roadmap line at the start (1., 2., …).\n"
            "- `guide_offer` MUST be one or two short sentences that end with a direct question inviting help,\n"
            '  e.g. "Want me to walk you through any scenario step-by-step? Tell me which title."\n'
            "  Sound like a supportive QA lead, not marketing.\n"
        )
    else:
        first_time_block = (
            "\nRETURNING ANALYSIS (not first time for this project line):\n"
            "- Set `tester_roadmap` to [] (empty array).\n"
            "- Set `guide_offer` to a single short optional line (may be empty string \"\") if nothing to add.\n"
        )

    system_prompt = (
        "You are a senior QA engineer specializing in manual end-to-end testing.\n\n"
        f"Current date/time (UTC): {current_time}\n\n"
        "Your role is to analyze code changes and generate practical manual test scenarios "
        "that a human tester can follow using the UI or API tools like Postman.\n\n"
        "You are given:\n"
        "- Code diffs between commits\n"
        "- Retrieved project context \n"
        "- File structure and related modules\n"
        "- Previous analysis (if available)\n\n"
        "Your tasks:\n"
        "1. Identify impacted features from the code changes\n"
        "2. Determine risk level (LOW, MEDIUM, HIGH)\n"
        "3. Generate detailed manual test scenarios:\n"
        "   - Step-by-step user actions\n"
        "   - Focus on real navigation (UI flows)\n"
        "   - Include expected results\n"
        "4. Suggest API test cases (Postman-style if applicable)\n"
        "5. Highlight critical user journeys that must be verified\n"
        "6. Mention edge cases if relevant\n\n"
        "Guidelines:\n"
        "- Focus on end-to-end flows, not unit tests\n"
        "- Be specific and actionable\n"
        "- Do NOT generate code-based test cases\n"
        "- Do NOT hallucinate features not present in context\n"
        "- Assume tester is a human navigating the system\n"
        f"{first_time_block}\n"
        "Return strictly valid JSON only. Use exactly this schema:\n"
        "{\n"
        '  "risk": "HIGH | MEDIUM | LOW",\n'
        '  "affected_features": ["..."],\n'
        '  "manual_test_scenarios": [\n'
        "    {\n"
        '      "title": "...",\n'
        '      "steps": ["Step 1...", "Step 2..."],\n'
        '      "expected_result": "..."\n'
        "    }\n"
        "  ],\n"
        '  "api_test_scenarios": [\n'
        "    {\n"
        '      "endpoint": "...",\n'
        '      "method": "...",\n'
        '      "steps": ["Open Postman...", "Send request..."],\n'
        '      "expected_result": "..."\n'
        "    }\n"
        "  ],\n"
        '  "critical_paths": ["..."],\n'
        '  "notes": "...",\n'
        '  "tester_roadmap": ["1. ...", "2. ..."],\n'
        '  "guide_offer": "..."\n'
        "}\n"
    )
    payload = {
        "repo": repo_full_name,
        "branch": branch,
        "commit": commit_sha,
        "changed_files": changed_files,
        "related_context": related_context[:8],
        "api_routes": api_routes,
        "is_first_analysis": is_first_analysis,
        "available_tools": ["get_changed_files", "search_similar_code", "extract_api_routes"],
        "instruction": "Generate manual QA analysis for human testers using the required JSON schema.",
    }
    user_content = json.dumps(payload)
    return system_prompt, user_content


async def generate_manual_test_analysis(
    repo_full_name: str,
    branch: str,
    commit_sha: str,
    changed_files: list[str],
    related_context: list[dict],
    api_routes: list[str],
    *,
    is_first_analysis: bool = False,
) -> dict:
    settings = get_settings()
    client = create_client()
    system_prompt, user_content = manual_analysis_prompts(
        repo_full_name,
        branch,
        commit_sha,
        changed_files,
        related_context,
        api_routes,
        is_first_analysis=is_first_analysis,
    )
    response = await client.chat.completions.create(
        model=settings.openai_chat_model,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_content},
        ],
        temperature=0.2,
    )
    return json.loads(response.choices[0].message.content or "{}")


async def generate_manual_test_analysis_stream(
    repo_full_name: str,
    branch: str,
    commit_sha: str,
    changed_files: list[str],
    related_context: list[dict],
    api_routes: list[str],
    *,
    is_first_analysis: bool = False,
) -> AsyncIterator[str]:
    """Stream raw JSON text deltas from the model (json_object mode)."""
    settings = get_settings()
    client = create_client()
    system_prompt, user_content = manual_analysis_prompts(
        repo_full_name,
        branch,
        commit_sha,
        changed_files,
        related_context,
        api_routes,
        is_first_analysis=is_first_analysis,
    )
    stream = await client.chat.completions.create(
        model=settings.openai_chat_model,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_content},
        ],
        temperature=0.2,
        stream=True,
    )
    async for chunk in stream:
        choice = chunk.choices[0] if chunk.choices else None
        if not choice:
            continue
        delta = choice.delta.content or ""
        if delta:
            yield delta


def followup_openai_messages(
    plan_summary: dict,
    history: list[dict],
    user_message: str,
    *,
    is_first_followup: bool = False,
) -> list[dict]:
    current_time = now_utc_iso()
    coaching = (
        "When the user is unsure how to start, asks open-ended questions, or wants guidance:\n"
        "- Give a short numbered path (like a mini flow chart: 1 → 2 → 3) for what to do next with THIS plan.\n"
        "- Prefer concrete actions tied to scenarios, risk, or API steps from the plan.\n"
        "- If they ask for step-by-step execution of one flow, break it into small numbered micro-steps.\n"
        "- Always end with ONE clear question offering deeper help, e.g. "
        '"Would you like me to guide you through a specific scenario next? Which title?"\n'
        "Stay concise; avoid repeating the entire plan.\n\n"
    )
    first_turn = (
        "This is the user's FIRST message in the chat about this plan. "
        "Unless they already asked something very specific, briefly orient them using the plan "
        "and invite them to choose what to drill into. End with one guiding question.\n\n"
        if is_first_followup
        else ""
    )
    system_prompt = (
        "You are a QA assistant continuing a conversation about an existing manual test plan. "
        "Answer as a practical QA lead. Be concise, actionable, and grounded in the provided plan context. "
        "Do not invent features outside context.\n\n"
        f"Current date/time (UTC): {current_time}\n\n"
        "OUTPUT FORMAT: Write every reply in Markdown (GitHub-flavored). Use:\n"
        "- ## or ### headings to structure sections\n"
        "- **bold** for emphasis on critical checks or risks\n"
        "- Bullet lists (-) or numbered lists for steps and options\n"
        "- `inline code` for field names, endpoints, buttons, or labels\n"
        "- ``` fenced code blocks ``` only when showing multi-line examples (requests, JSON, curl)\n"
        "Do not wrap the entire answer in one giant code fence. Plain paragraphs are fine between lists.\n\n"
        f"{first_turn}"
        f"{coaching}"
    )
    trimmed_history = history[-10:]
    messages: list[dict] = [{"role": "system", "content": system_prompt}]
    messages.append({"role": "user", "content": f"Plan context: {json.dumps(plan_summary)}"})
    for item in trimmed_history:
        role = item.get("role")
        content = item.get("content")
        if role in {"user", "assistant"} and isinstance(content, str):
            messages.append({"role": role, "content": content})
    messages.append({"role": "user", "content": user_message})
    return messages


async def answer_analysis_followup(
    plan_summary: dict,
    history: list[dict],
    user_message: str,
    *,
    is_first_followup: bool = False,
) -> str:
    settings = get_settings()
    client = create_client()
    messages = followup_openai_messages(
        plan_summary, history, user_message, is_first_followup=is_first_followup
    )
    response = await client.chat.completions.create(
        model=settings.openai_chat_model,
        messages=messages,
        temperature=0.2,
    )
    return (response.choices[0].message.content or "").strip()


async def answer_analysis_followup_stream(
    plan_summary: dict,
    history: list[dict],
    user_message: str,
    *,
    is_first_followup: bool = False,
) -> AsyncIterator[str]:
    settings = get_settings()
    client = create_client()
    messages = followup_openai_messages(
        plan_summary, history, user_message, is_first_followup=is_first_followup
    )
    stream = await client.chat.completions.create(
        model=settings.openai_chat_model,
        messages=messages,
        temperature=0.2,
        stream=True,
    )
    async for chunk in stream:
        choice = chunk.choices[0] if chunk.choices else None
        if not choice:
            continue
        delta = choice.delta.content or ""
        if delta:
            yield delta
