from typing import Any

import jwt
from fastapi import Depends, Header, HTTPException, status
from jwt import PyJWKClient

from src.config.settings import Settings, get_settings


def _strict_jwt_environments(settings: Settings) -> bool:
    env = (settings.app_env or "").strip().lower()
    return env in ("production", "prod", "staging")


async def get_current_user(
    authorization: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing bearer token")

    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing bearer token")

    if not settings.clerk_jwks_url or settings.skip_clerk_jwt_verify:
        try:
            payload = jwt.decode(token, options={"verify_signature": False})
            sub = payload.get("sub")
            return {"sub": str(sub) if sub else "dev-user", "token": token}
        except Exception:
            return {"sub": "dev-user", "token": token}

    try:
        jwks_client = PyJWKClient(settings.clerk_jwks_url)
        signing_key = jwks_client.get_signing_key_from_jwt(token)
        header = jwt.get_unverified_header(token)
        alg = header.get("alg") or "RS256"
        payload = jwt.decode(
            token,
            signing_key.key,
            algorithms=[alg],
            options={"verify_aud": False},
            leeway=60,
        )
        return payload
    except HTTPException:
        raise
    except Exception as exc:
        if not _strict_jwt_environments(settings):
            try:
                payload = jwt.decode(token, options={"verify_signature": False})
                sub = payload.get("sub")
                if isinstance(sub, str) and sub:
                    return {**payload, "token": token}
            except Exception:
                pass
            return {"sub": "dev-user", "token": token}
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid authentication token") from exc
