"""Reverse proxy to the LightRAG server plus a small typed client.

The browser only ever talks to the Studio backend; everything under
/lightrag/* is forwarded to the configured LightRAG server with credentials
injected server-side (X-API-Key and/or a JWT obtained from LightRAG /login).
Responses are streamed through untouched so /query/stream NDJSON and
multipart uploads work end to end.
"""

from __future__ import annotations

import time
from typing import AsyncIterator

import httpx
from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse

from .config import StudioSettings, get_settings
from .routers.auth import require_auth

# Hop-by-hop headers must not be forwarded either way.
_HOP_BY_HOP = {
    "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
    "te", "trailers", "transfer-encoding", "upgrade", "host",
    "content-length",
}


class LightRAGClient:
    """Shared async client with credential injection and JWT caching."""

    def __init__(self, settings: StudioSettings):
        self.settings = settings
        self.http = httpx.AsyncClient(
            base_url=settings.lightrag_api_base_url,
            timeout=httpx.Timeout(30.0, read=300.0),
        )
        self._jwt: str | None = None
        self._jwt_obtained_at = 0.0

    async def aclose(self) -> None:
        await self.http.aclose()

    async def _login_jwt(self) -> str | None:
        s = self.settings
        if not (s.lightrag_username and s.lightrag_password):
            return None
        # LightRAG tokens default to hours of validity; refresh every 30 min.
        if self._jwt and time.monotonic() - self._jwt_obtained_at < 1800:
            return self._jwt
        resp = await self.http.post(
            "/login",
            data={"username": s.lightrag_username, "password": s.lightrag_password},
        )
        if resp.status_code == 200:
            self._jwt = resp.json().get("access_token")
            self._jwt_obtained_at = time.monotonic()
        return self._jwt

    async def auth_headers(self) -> dict[str, str]:
        headers: dict[str, str] = {}
        if self.settings.lightrag_api_key:
            headers["X-API-Key"] = self.settings.lightrag_api_key
        else:
            token = await self._login_jwt()
            if token:
                headers["Authorization"] = f"Bearer {token}"
        return headers

    async def get_health(self) -> dict:
        """Health snapshot; {'reachable': False, ...} instead of raising."""
        try:
            resp = await self.http.get(
                "/health", headers=await self.auth_headers(), timeout=5.0
            )
            data = resp.json()
            data["reachable"] = True
            return data
        except Exception as exc:  # connection refused, timeout, bad JSON...
            return {"reachable": False, "error": str(exc)}


def get_client(request: Request) -> LightRAGClient:
    return request.app.state.lightrag_client


router = APIRouter(tags=["lightrag-proxy"])


@router.api_route(
    "/lightrag/{path:path}",
    methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    dependencies=[Depends(require_auth)],
)
async def proxy(path: str, request: Request) -> StreamingResponse:
    client: LightRAGClient = request.app.state.lightrag_client

    headers = {
        k: v
        for k, v in request.headers.items()
        if k.lower() not in _HOP_BY_HOP and k.lower() != "authorization"
    }
    headers.update(await client.auth_headers())

    upstream = client.http.build_request(
        request.method,
        f"/{path}",
        params=request.url.query,
        headers=headers,
        content=request.stream(),
    )
    try:
        resp = await client.http.send(upstream, stream=True)
    except httpx.HTTPError as exc:
        return StreamingResponse(
            iter([f'{{"detail": "LightRAG server unreachable: {exc}"}}'.encode()]),
            status_code=502,
            media_type="application/json",
        )

    async def body() -> AsyncIterator[bytes]:
        try:
            async for chunk in resp.aiter_raw():
                yield chunk
        finally:
            await resp.aclose()

    response_headers = {
        k: v for k, v in resp.headers.items() if k.lower() not in _HOP_BY_HOP
    }
    return StreamingResponse(
        body(), status_code=resp.status_code, headers=response_headers
    )


def create_lightrag_client(settings: StudioSettings | None = None) -> LightRAGClient:
    return LightRAGClient(settings or get_settings())
