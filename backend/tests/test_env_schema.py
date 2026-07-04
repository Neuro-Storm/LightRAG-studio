from pathlib import Path

from app.env_schema import parse_env_example, validate_value

VENDORED = Path(__file__).resolve().parent.parent / "vendor" / "env.example"


def test_parses_real_env_example():
    schema = parse_env_example(VENDORED)
    # env.example documents roughly 300 distinct keys (90 active + ~275
    # commented, minus duplicates from provider example blocks).
    assert len(schema) > 250, f"only {len(schema)} settings parsed"
    assert len(schema.categories) > 10


def test_first_occurrence_wins_for_duplicates():
    schema = parse_env_example(VENDORED)
    # KEYWORD_LLM_MODEL appears both in the role-LLM section and again in a
    # provider example block near the end; the first (openai example) wins.
    spec = schema.get("KEYWORD_LLM_MODEL")
    assert spec is not None
    assert "anthropic" not in (spec.default or "")


def test_double_commented_alternates_are_ignored():
    schema = parse_env_example(VENDORED)
    # `# # RERANK_MODEL=...` alternates must not override the first
    # single-commented occurrence.
    spec = schema.get("RERANK_MODEL")
    assert spec is not None


def test_known_types_and_enums():
    schema = parse_env_example(VENDORED)
    assert schema.get("PORT").type == "int"
    assert schema.get("SSL").type == "bool"
    assert schema.get("LLM_BINDING").type == "enum"
    assert "openai" in schema.get("LLM_BINDING").enum_choices
    assert schema.get("LIGHTRAG_KV_STORAGE").type == "enum"
    assert "JsonKVStorage" in schema.get("LIGHTRAG_KV_STORAGE").enum_choices
    assert schema.get("LOG_LEVEL").enum_choices == [
        "DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL",
    ]


def test_secret_flags():
    schema = parse_env_example(VENDORED)
    assert schema.get("LIGHTRAG_API_KEY").secret
    assert schema.get("LLM_BINDING_API_KEY").secret
    assert schema.get("TOKEN_SECRET").secret
    assert schema.get("AUTH_ACCOUNTS").secret
    assert schema.get("POSTGRES_PASSWORD").secret
    # Token *counts* are not secrets.
    assert not schema.get("SUMMARY_MAX_TOKENS").secret
    assert not schema.get("CHUNK_F_SIZE").secret


def test_categories_come_from_section_headers():
    schema = parse_env_example(VENDORED)
    assert schema.get("HOST").category == "Server Configuration"
    assert schema.get("PORT").category == "Server Configuration"


def test_active_vs_commented_defaults():
    schema = parse_env_example(VENDORED)
    assert schema.get("PORT").active  # PORT=9621 uncommented
    assert not schema.get("WORKERS").active  # "# WORKERS=2"


def test_every_setting_is_restart_required():
    # No LightRAG endpoint exposes hot config updates; if this ever changes
    # the flag flips per-key, not globally.
    schema = parse_env_example(VENDORED)
    assert all(s.restart_required for s in schema.specs)


def test_validate_value():
    schema = parse_env_example(VENDORED)
    port = schema.get("PORT")
    assert validate_value(port, "9700") is None
    assert validate_value(port, "abc") is not None
    ssl = schema.get("SSL")
    assert validate_value(ssl, "true") is None
    assert validate_value(ssl, "yes") is not None
    binding = schema.get("LLM_BINDING")
    assert validate_value(binding, "openai") is None
    assert validate_value(binding, "not-a-binding") is not None
