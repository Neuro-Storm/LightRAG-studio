"""Server status + lifecycle endpoints and the live log WebSocket."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, Depends, HTTPException, Request, WebSocket
from fastapi.websockets import WebSocketDisconnect
from pydantic import BaseModel

from ..config import get_settings
from ..process_manager import CommandResult, ProcessError, ProcessManager
from .auth import require_auth

router = APIRouter(prefix="/api/server", tags=["server"])


def _manager(request: Request) -> ProcessManager:
    return request.app.state.process_manager


class ConfirmBody(BaseModel):
    confirm: bool = False


@router.get("/status", dependencies=[Depends(require_auth)])
async def server_status(request: Request) -> dict:
    health = await request.app.state.lightrag_client.get_health()
    return {
        "lightrag_url": get_settings().lightrag_api_base_url,
        "health": health,
        "process": _manager(request).status(),
    }


@router.post("/start", dependencies=[Depends(require_auth)])
async def start_server(request: Request) -> dict:
    try:
        return await _manager(request).start()
    except ProcessError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail)


@router.post("/stop", dependencies=[Depends(require_auth)])
async def stop_server(request: Request, body: ConfirmBody) -> dict:
    if not body.confirm:
        raise HTTPException(status_code=400, detail="confirm: true is required")
    try:
        return await _manager(request).stop()
    except ProcessError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail)


@router.post("/restart", dependencies=[Depends(require_auth)])
async def restart_server(request: Request, body: ConfirmBody) -> dict:
    if not body.confirm:
        raise HTTPException(status_code=400, detail="confirm: true is required")
    try:
        result = await _manager(request).restart()
    except ProcessError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail)
    if isinstance(result, CommandResult):
        return {
            "mode": "external",
            "command": result.command,
            "returncode": result.returncode,
            "output": result.output,
        }
    return result


@router.websocket("/logs")
async def logs_ws(websocket: WebSocket) -> None:
    # WebSocket auth: token passed as ?token= (browsers can't set headers on WS).
    from .auth import _serializer  # local import to reuse the serializer

    settings = get_settings()
    if settings.auth_enabled:
        token = websocket.query_params.get("token", "")
        try:
            _serializer(settings).loads(
                token, max_age=settings.studio_token_ttl_hours * 3600
            )
        except Exception:
            await websocket.close(code=4401)
            return

    await websocket.accept()
    manager: ProcessManager = websocket.app.state.process_manager
    queue = manager.subscribe()
    try:
        for line in manager.log_snapshot():
            await websocket.send_text(line)
        while True:
            line = await queue.get()
            await websocket.send_text(line)
    except (WebSocketDisconnect, asyncio.CancelledError):
        pass
    finally:
        manager.unsubscribe(queue)
