"""Studio's own configuration, loaded from environment / its own .env file.

This is deliberately separate from the LightRAG server's .env: the Studio is a
third-party application that *edits* the LightRAG .env (LIGHTRAG_ENV_PATH) but
is configured through its own small set of STUDIO_* / LIGHTRAG_* variables.
"""

from __future__ import annotations

import secrets
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_DIR = Path(__file__).resolve().parent.parent
DEFAULT_ENV_EXAMPLE = _BACKEND_DIR / "vendor" / "env.example"


class StudioSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore"
    )

    # Where the Studio itself listens
    studio_host: str = "127.0.0.1"
    studio_port: int = 9700
    # CORS origins for the dev frontend; "*" is acceptable because auth is
    # bearer-token based (no cookies). Comma-separated list or "*".
    studio_cors_origins: str = "*"

    # Studio's own login. If username/password are unset the Studio runs with
    # NO authentication — only safe on a loopback bind.
    studio_username: str = ""
    studio_password: str = ""
    # Secret for signing session tokens. Random per-process when unset, which
    # means sessions do not survive a Studio restart.
    studio_token_secret: str = ""
    studio_token_ttl_hours: int = 24

    # The LightRAG server this Studio drives.
    lightrag_api_base_url: str = "http://localhost:9621"
    # Injected as X-API-Key on every proxied request (if set).
    lightrag_api_key: str = ""
    # Alternative: JWT account login against LightRAG's /login (if set).
    lightrag_username: str = ""
    lightrag_password: str = ""

    # The LightRAG .env file the settings editor reads/writes. Empty disables
    # the settings editor with a clear error instead of guessing a path.
    lightrag_env_path: str = ""
    # Schema source; defaults to the vendored snapshot of env.example.
    lightrag_env_example_path: str = str(DEFAULT_ENV_EXAMPLE)

    # Process lifecycle control.
    #   external: Studio never touches the process; restart runs
    #             RESTART_COMMAND if configured, otherwise the UI only marks
    #             "restart required".
    #   managed:  Studio spawns lightrag-server itself via
    #             LIGHTRAG_START_COMMAND and can start/stop/restart it.
    process_mode: Literal["external", "managed"] = "external"
    lightrag_start_command: str = ""
    lightrag_start_cwd: str = ""
    restart_command: str = ""

    def token_secret(self) -> str:
        if not self.studio_token_secret:
            # Cache a per-process random secret so all requests agree.
            object.__setattr__(
                self, "studio_token_secret", secrets.token_urlsafe(32)
            )
        return self.studio_token_secret

    @property
    def auth_enabled(self) -> bool:
        return bool(self.studio_username and self.studio_password)

    def cors_origins(self) -> list[str]:
        raw = self.studio_cors_origins.strip()
        if raw == "*" or not raw:
            return ["*"]
        return [o.strip() for o in raw.split(",") if o.strip()]


_settings: StudioSettings | None = None


def get_settings() -> StudioSettings:
    global _settings
    if _settings is None:
        _settings = StudioSettings()
    return _settings


def reset_settings() -> None:
    """Test hook: force re-read of environment on next get_settings()."""
    global _settings
    _settings = None
