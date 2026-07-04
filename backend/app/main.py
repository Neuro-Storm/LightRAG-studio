"""LightRAG Studio backend entry point."""

from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import lightrag_proxy
from .config import get_settings
from .lightrag_proxy import create_lightrag_client
from .process_manager import ProcessManager
from .routers import auth, server, settings as settings_router

FRONTEND_DIST = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"


@asynccontextmanager
async def lifespan(app: FastAPI):
    studio_settings = get_settings()
    app.state.lightrag_client = create_lightrag_client(studio_settings)
    app.state.process_manager = ProcessManager(studio_settings)
    try:
        yield
    finally:
        await app.state.process_manager.shutdown()
        await app.state.lightrag_client.aclose()


def create_app() -> FastAPI:
    studio_settings = get_settings()
    app = FastAPI(title="LightRAG Studio", version="0.1.0", lifespan=lifespan)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=studio_settings.cors_origins(),
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(auth.router)
    app.include_router(settings_router.router)
    app.include_router(server.router)
    app.include_router(lightrag_proxy.router)

    if FRONTEND_DIST.is_dir():
        app.mount(
            "/assets",
            StaticFiles(directory=FRONTEND_DIST / "assets"),
            name="assets",
        )

        @app.get("/{full_path:path}", include_in_schema=False)
        async def spa(full_path: str) -> FileResponse:
            candidate = FRONTEND_DIST / full_path
            if full_path and candidate.is_file():
                return FileResponse(candidate)
            return FileResponse(FRONTEND_DIST / "index.html")

    return app


def run() -> None:
    import uvicorn

    studio_settings = get_settings()
    uvicorn.run(
        create_app(),
        host=studio_settings.studio_host,
        port=studio_settings.studio_port,
    )


if __name__ == "__main__":
    run()
