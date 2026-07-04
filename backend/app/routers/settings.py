"""Settings API: schema-driven read/edit of the LightRAG .env file.

No LightRAG HTTP endpoint exposes runtime configuration updates, so every
change saved here is restart-required by definition. GET merges three layers:
the parsed env.example schema, the current .env values, and (when the server
is reachable) the live values reported by /health — so the UI can show drift
between what's on disk and what the running process actually uses.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from ..config import get_settings
from ..env_schema import SettingsSchema, parse_env_example, validate_value
from ..env_store import EnvStore, EnvStoreError
from .auth import require_auth

# /health "configuration" field -> env key, for the drift indicator.
LIVE_KEY_MAP = {
    "llm_binding": "LLM_BINDING",
    "llm_binding_host": "LLM_BINDING_HOST",
    "llm_model": "LLM_MODEL",
    "embedding_binding": "EMBEDDING_BINDING",
    "embedding_binding_host": "EMBEDDING_BINDING_HOST",
    "embedding_model": "EMBEDDING_MODEL",
    "kv_storage": "LIGHTRAG_KV_STORAGE",
    "doc_status_storage": "LIGHTRAG_DOC_STATUS_STORAGE",
    "graph_storage": "LIGHTRAG_GRAPH_STORAGE",
    "vector_storage": "LIGHTRAG_VECTOR_STORAGE",
    "summary_language": "SUMMARY_LANGUAGE",
    "summary_max_tokens": "SUMMARY_MAX_TOKENS",
    "summary_context_size": "SUMMARY_CONTEXT_SIZE",
    "force_llm_summary_on_merge": "FORCE_LLM_SUMMARY_ON_MERGE",
    "max_parallel_insert": "MAX_PARALLEL_INSERT",
    "cosine_threshold": "COSINE_THRESHOLD",
    "min_rerank_score": "MIN_RERANK_SCORE",
    "related_chunk_number": "RELATED_CHUNK_NUMBER",
    "max_async": "MAX_ASYNC",
    "llm_timeout": "LLM_TIMEOUT",
    "embedding_func_max_async": "EMBEDDING_FUNC_MAX_ASYNC",
    "embedding_batch_num": "EMBEDDING_BATCH_NUM",
    "embedding_timeout": "EMBEDDING_TIMEOUT",
    "enable_llm_cache": "ENABLE_LLM_CACHE",
    "enable_llm_cache_for_extract": "ENABLE_LLM_CACHE_FOR_EXTRACT",
    "rerank_binding": "RERANK_BINDING",
    "rerank_model": "RERANK_MODEL",
    "rerank_binding_host": "RERANK_BINDING_HOST",
    "rerank_max_async": "RERANK_MAX_ASYNC",
    "rerank_timeout": "RERANK_TIMEOUT",
    "vlm_process_enable": "VLM_PROCESS_ENABLE",
    "max_graph_nodes": "MAX_GRAPH_NODES",
    "workspace": "WORKSPACE",
}


@lru_cache(maxsize=4)
def load_schema(example_path: str) -> SettingsSchema:
    return parse_env_example(example_path)


def get_schema() -> SettingsSchema:
    settings = get_settings()
    try:
        return load_schema(settings.lightrag_env_example_path)
    except FileNotFoundError:
        raise HTTPException(
            status_code=500,
            detail=(
                "env.example schema source not found at "
                f"{settings.lightrag_env_example_path!r} "
                "(set LIGHTRAG_ENV_EXAMPLE_PATH)"
            ),
        )


def get_store() -> EnvStore:
    settings = get_settings()
    if not settings.lightrag_env_path:
        raise HTTPException(
            status_code=400,
            detail=(
                "LIGHTRAG_ENV_PATH is not configured; point it at the "
                "LightRAG server's .env file to enable the settings editor"
            ),
        )
    return EnvStore(settings.lightrag_env_path)


def mask_secret(value: str) -> str:
    if len(value) > 8:
        return f"••••{value[-4:]}"
    return "(set)"


class SettingsUpdate(BaseModel):
    # KEY -> new value; null removes the key from .env (revert to default).
    updates: dict[str, Any]


router = APIRouter(prefix="/api/settings", tags=["settings"])


@router.get("", dependencies=[Depends(require_auth)])
async def get_all_settings(request: Request) -> dict:
    schema = get_schema()
    store = get_store()
    env_values = store.get_all()

    health = await request.app.state.lightrag_client.get_health()
    live_config = health.get("configuration") or {}
    live_values = {
        LIVE_KEY_MAP[k]: v for k, v in live_config.items() if k in LIVE_KEY_MAP
    }

    items = []
    for spec in schema.specs:
        raw = env_values.get(spec.key)
        entry = spec.to_dict()
        entry["is_set"] = raw is not None
        if raw is None:
            entry["value"] = None
        elif spec.secret:
            entry["value"] = mask_secret(raw)
        else:
            entry["value"] = raw
        if spec.key in live_values:
            live = live_values[spec.key]
            entry["live_value"] = None if spec.secret else live
            effective = raw if raw is not None else spec.default
            entry["drift"] = (
                live is not None
                and effective is not None
                and str(live).strip().lower() != str(effective).strip().lower()
            )
        items.append(entry)

    return {
        "env_path": str(store.path),
        "env_exists": store.exists(),
        "server_reachable": health.get("reachable", False),
        "categories": schema.categories,
        "settings": items,
    }


@router.put("", dependencies=[Depends(require_auth)])
async def update_settings(body: SettingsUpdate) -> dict:
    schema = get_schema()
    store = get_store()

    normalized: dict[str, str | None] = {}
    errors: dict[str, str] = {}
    for key, value in body.updates.items():
        spec = schema.get(key)
        if spec is None:
            errors[key] = f"Unknown setting {key!r} (not present in env.example)"
            continue
        if value is None:
            normalized[key] = None
            continue
        if isinstance(value, bool):
            text = "true" if value else "false"
        else:
            text = str(value)
        error = validate_value(spec, text)
        if error:
            errors[key] = error
            continue
        normalized[key] = text

    if errors:
        raise HTTPException(status_code=422, detail=errors)

    try:
        backup = store.set_many(normalized)
    except EnvStoreError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    return {
        "saved": sorted(normalized.keys()),
        "backup": str(backup) if backup else None,
        # Nothing can be hot-applied without LightRAG-side endpoints.
        "restart_required": bool(normalized),
    }
