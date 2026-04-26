from typing import Any
from urllib.parse import urlencode

import httpx

from src.config.settings import get_settings


GITHUB_API = "https://api.github.com"
GITHUB_OAUTH = "https://github.com/login/oauth/access_token"


def build_oauth_url(state: str) -> str:
    settings = get_settings()
    params = {
        "client_id": settings.github_client_id,
        "redirect_uri": settings.github_oauth_redirect_uri,
        "scope": "repo read:user",
        "state": state,
    }
    return f"https://github.com/login/oauth/authorize?{urlencode(params)}"


async def exchange_code_for_token(code: str) -> str:
    settings = get_settings()
    payload = {
        "client_id": settings.github_client_id,
        "client_secret": settings.github_client_secret,
        "code": code,
        "redirect_uri": settings.github_oauth_redirect_uri,
    }
    headers = {"Accept": "application/json"}
    async with httpx.AsyncClient(timeout=20.0) as client:
        response = await client.post(GITHUB_OAUTH, data=payload, headers=headers)
        response.raise_for_status()
        data = response.json()
    token = data.get("access_token")
    if not token:
        raise ValueError("GitHub token exchange failed")
    return token


async def github_get(path: str, token: str, params: dict[str, Any] | None = None) -> Any:
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"}
    async with httpx.AsyncClient(timeout=30.0) as client:
        response = await client.get(f"{GITHUB_API}{path}", headers=headers, params=params)
        response.raise_for_status()
        return response.json()
