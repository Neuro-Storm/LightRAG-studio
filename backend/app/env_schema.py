"""Parse LightRAG's env.example into a structured settings schema.

env.example follows a consistent convention:

    ###########################
    ### Server Configuration          <- section header between ####-rulers
    ###########################
    ### HOST binds to all ...         <- description lines for what follows
    HOST=0.0.0.0                      <- active setting (uncommented default)
    # WORKERS=2                       <- documented default (commented out)
    # # RERANK_MODEL=rerank-v3.5      <- alternate example (ignored)

The first occurrence of a key wins; later duplicates (provider-specific
example blocks re-list keys like KEYWORD_LLM_MODEL) are skipped.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

# Enum choices mirrored from the LightRAG codebase (lightrag/api/config.py
# argparse `choices` and lightrag/kg/__init__.py::STORAGE_IMPLEMENTATIONS).
# Vendored on purpose: the Studio never imports the lightrag package.
LLM_BINDING_CHOICES = [
    "lollms", "ollama", "openai", "openai-ollama", "azure_openai",
    "bedrock", "gemini",
]
EMBEDDING_BINDING_CHOICES = [
    "lollms", "ollama", "openai", "azure_openai", "bedrock", "jina",
    "gemini", "voyageai",
]
RERANK_BINDING_CHOICES = ["null", "cohere", "jina", "aliyun"]

STORAGE_CHOICES = {
    "LIGHTRAG_KV_STORAGE": [
        "JsonKVStorage", "RedisKVStorage", "PGKVStorage", "MongoKVStorage",
        "OpenSearchKVStorage",
    ],
    "LIGHTRAG_GRAPH_STORAGE": [
        "NetworkXStorage", "Neo4JStorage", "PGGraphStorage",
        "MongoGraphStorage", "MemgraphStorage", "OpenSearchGraphStorage",
    ],
    "LIGHTRAG_VECTOR_STORAGE": [
        "NanoVectorDBStorage", "MilvusVectorDBStorage", "PGVectorStorage",
        "FaissVectorDBStorage", "QdrantVectorDBStorage",
        "MongoVectorDBStorage", "OpenSearchVectorDBStorage",
    ],
    "LIGHTRAG_DOC_STATUS_STORAGE": [
        "JsonDocStatusStorage", "RedisDocStatusStorage", "PGDocStatusStorage",
        "MongoDocStatusStorage", "OpenSearchDocStatusStorage",
    ],
}

# Extra env vars each storage backend requires (mirrors
# lightrag/kg/__init__.py::STORAGE_ENV_REQUIREMENTS, collapsed per backend).
STORAGE_ENV_REQUIREMENTS = {
    "Neo4JStorage": ["NEO4J_URI", "NEO4J_USERNAME", "NEO4J_PASSWORD"],
    "MemgraphStorage": ["MEMGRAPH_URI"],
    "RedisKVStorage": ["REDIS_URI"],
    "RedisDocStatusStorage": ["REDIS_URI"],
    "MongoKVStorage": ["MONGO_URI", "MONGO_DATABASE"],
    "MongoGraphStorage": ["MONGO_URI", "MONGO_DATABASE"],
    "MongoVectorDBStorage": ["MONGO_URI", "MONGO_DATABASE"],
    "MongoDocStatusStorage": ["MONGO_URI", "MONGO_DATABASE"],
    "PGKVStorage": ["POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DATABASE"],
    "PGVectorStorage": ["POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DATABASE"],
    "PGGraphStorage": ["POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DATABASE"],
    "PGDocStatusStorage": ["POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DATABASE"],
    "MilvusVectorDBStorage": ["MILVUS_URI"],
    "QdrantVectorDBStorage": ["QDRANT_URL"],
}

ENUM_OVERRIDES: dict[str, list[str]] = {
    "LLM_BINDING": LLM_BINDING_CHOICES,
    "EMBEDDING_BINDING": EMBEDDING_BINDING_CHOICES,
    "RERANK_BINDING": RERANK_BINDING_CHOICES,
    "EXTRACT_LLM_BINDING": LLM_BINDING_CHOICES,
    "KEYWORD_LLM_BINDING": LLM_BINDING_CHOICES,
    "QUERY_LLM_BINDING": LLM_BINDING_CHOICES,
    "VLM_LLM_BINDING": LLM_BINDING_CHOICES,
    "LOG_LEVEL": ["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"],
    "JWT_ALGORITHM": ["HS256", "HS384", "HS512"],
    "LIGHTRAG_RUNTIME_TARGET": ["host", "compose"],
    **STORAGE_CHOICES,
}

# Key-name markers that flag a value as secret. "TOKEN" alone is too broad
# (SUMMARY_MAX_TOKENS, CHUNK_TOKEN_SIZE...), hence the suffix form.
_SECRET_MARKERS = ("API_KEY", "PASSWORD", "SECRET", "PASSPHRASE", "ACCESS_KEY")
_SECRET_EXACT = {"AUTH_ACCOUNTS"}  # username:password pairs

_RULER_RE = re.compile(r"^#{4,}\s*$")
# Setting line: optionally commented once. `# # KEY=...` (double comment) is
# an alternate example and must NOT match.
_SETTING_RE = re.compile(r"^(#\s)?([A-Z][A-Z0-9_]*)\s*=\s*(.*)$")
_BOOL_RE = re.compile(r"^(true|false)$", re.IGNORECASE)
_INT_RE = re.compile(r"^-?\d+$")
_FLOAT_RE = re.compile(r"^-?\d+\.\d+$")


@dataclass
class SettingSpec:
    key: str
    category: str
    type: str  # bool | int | float | json | enum | string
    default: str | None
    description: str
    secret: bool
    enum_choices: list[str] | None = None
    active: bool = False  # uncommented in env.example
    # No LightRAG HTTP endpoint exposes runtime config updates, so every
    # setting currently requires a server restart to take effect. The flag is
    # kept per-spec so hot-apply can be introduced later without an API break.
    restart_required: bool = True
    line: int = 0

    def to_dict(self) -> dict:
        return {
            "key": self.key,
            "category": self.category,
            "type": self.type,
            "default": self.default,
            "description": self.description,
            "secret": self.secret,
            "enum_choices": self.enum_choices,
            "active": self.active,
            "restart_required": self.restart_required,
        }


@dataclass
class SettingsSchema:
    specs: list[SettingSpec] = field(default_factory=list)

    def __post_init__(self) -> None:
        self._by_key = {s.key: s for s in self.specs}

    def get(self, key: str) -> SettingSpec | None:
        return self._by_key.get(key)

    def __contains__(self, key: str) -> bool:
        return key in self._by_key

    def __len__(self) -> int:
        return len(self.specs)

    @property
    def categories(self) -> list[str]:
        seen: list[str] = []
        for s in self.specs:
            if s.category not in seen:
                seen.append(s.category)
        return seen


def _strip_quotes(value: str) -> str:
    value = value.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
        return value[1:-1]
    return value


def _infer_type(key: str, value: str) -> tuple[str, list[str] | None]:
    if key in ENUM_OVERRIDES:
        return "enum", ENUM_OVERRIDES[key]
    stripped = value.strip()
    if _BOOL_RE.match(stripped):
        return "bool", None
    if _INT_RE.match(stripped):
        return "int", None
    if _FLOAT_RE.match(stripped):
        return "float", None
    if stripped.startswith("{") or stripped.startswith("["):
        return "json", None
    return "string", None


def _is_secret(key: str) -> bool:
    if key in _SECRET_EXACT:
        return True
    return any(marker in key for marker in _SECRET_MARKERS)


def _clean_description(lines: list[str]) -> str:
    out: list[str] = []
    for line in lines:
        text = line.lstrip("#").strip()
        if text:
            out.append(text)
    return " ".join(out)


def parse_env_example(path: str | Path) -> SettingsSchema:
    text = Path(path).read_text(encoding="utf-8")
    specs: list[SettingSpec] = []
    seen: set[str] = set()

    category = "General"
    desc_lines: list[str] = []
    in_header = False  # between an opening #### ruler and its closing ruler
    header_lines: list[str] = []

    for lineno, raw in enumerate(text.splitlines(), start=1):
        line = raw.rstrip()

        if _RULER_RE.match(line):
            if in_header and header_lines:
                title = _clean_description(header_lines)
                if title:
                    category = title
                header_lines = []
                in_header = False
            else:
                in_header = True
                header_lines = []
            desc_lines = []
            continue

        if in_header:
            header_lines.append(line)
            continue

        if not line.strip():
            desc_lines = []
            continue

        m = _SETTING_RE.match(line)
        if m and not line.startswith("# #"):
            commented, key, value = m.group(1), m.group(2), m.group(3)
            if key in seen:
                desc_lines = []
                continue
            seen.add(key)
            default = _strip_quotes(value)
            type_, choices = _infer_type(key, default)
            specs.append(
                SettingSpec(
                    key=key,
                    category=category,
                    type=type_,
                    default=default if default else None,
                    description=_clean_description(desc_lines),
                    secret=_is_secret(key),
                    enum_choices=choices,
                    active=commented is None,
                    line=lineno,
                )
            )
            # Consecutive settings under one comment block share it.
            continue

        if line.startswith("#"):
            desc_lines.append(line)

    return SettingsSchema(specs=specs)


def validate_value(spec: SettingSpec, value: str) -> str | None:
    """Return an error message if `value` doesn't fit `spec`, else None."""
    if spec.type == "bool":
        if value.strip().lower() not in ("true", "false"):
            return f"{spec.key}: expected true/false, got {value!r}"
    elif spec.type == "int":
        if not _INT_RE.match(value.strip()):
            return f"{spec.key}: expected an integer, got {value!r}"
    elif spec.type == "float":
        stripped = value.strip()
        if not (_FLOAT_RE.match(stripped) or _INT_RE.match(stripped)):
            return f"{spec.key}: expected a number, got {value!r}"
    elif spec.type == "enum":
        if spec.enum_choices and value.strip() not in spec.enum_choices:
            return (
                f"{spec.key}: expected one of {spec.enum_choices}, "
                f"got {value!r}"
            )
    return None
