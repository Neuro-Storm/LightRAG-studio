"""Studio's own authentication: single operator account, signed bearer tokens.

Entirely separate from LightRAG's auth — LightRAG credentials live server-side
in the proxy configuration and never reach the browser.
"""

from __future__ import annotations

import hmac

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from pydantic import BaseModel

from ..config import StudioSettings, get_settings

_bearer = HTTPBearer(auto_error=False)


def _serializer(settings: StudioSettings) -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(settings.token_secret(), salt="studio-session")


def create_token(settings: StudioSettings, username: str) -> str:
    return _serializer(settings).dumps({"sub": username})


def require_auth(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
) -> str:
    """Dependency guarding every Studio endpoint except login/status."""
    settings = get_settings()
    if not settings.auth_enabled:
        return "anonymous"
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing bearer token",
        )
    try:
        payload = _serializer(settings).loads(
            credentials.credentials,
            max_age=settings.studio_token_ttl_hours * 3600,
        )
    except SignatureExpired:
        raise HTTPException(status_code=401, detail="Session expired")
    except BadSignature:
        raise HTTPException(status_code=401, detail="Invalid token")
    return payload.get("sub", "unknown")


class LoginRequest(BaseModel):
    username: str
    password: str


router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.get("/status")
async def auth_status() -> dict:
    settings = get_settings()
    return {"auth_required": settings.auth_enabled}


@router.post("/login")
async def login(body: LoginRequest) -> dict:
    settings = get_settings()
    if not settings.auth_enabled:
        raise HTTPException(
            status_code=400,
            detail="Authentication is not configured on this Studio",
        )
    user_ok = hmac.compare_digest(body.username, settings.studio_username)
    pass_ok = hmac.compare_digest(body.password, settings.studio_password)
    if not (user_ok and pass_ok):
        raise HTTPException(status_code=401, detail="Invalid credentials")
    return {
        "token": create_token(settings, body.username),
        "ttl_hours": settings.studio_token_ttl_hours,
    }
