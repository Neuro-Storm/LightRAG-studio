"""API-level tests: settings masking/validation and Studio auth."""

import pytest
from fastapi.testclient import TestClient

from app import config as app_config


@pytest.fixture()
def client(tmp_path, monkeypatch):
    env_file = tmp_path / "lightrag.env"
    env_file.write_text(
        "HOST=0.0.0.0\nPORT=9621\nLIGHTRAG_API_KEY=supersecretvalue123\n",
        encoding="utf-8",
    )
    monkeypatch.setenv("LIGHTRAG_ENV_PATH", str(env_file))
    # Point the LightRAG client at a dead port so get_health() reports
    # unreachable instead of hitting anything real.
    monkeypatch.setenv("LIGHTRAG_API_BASE_URL", "http://127.0.0.1:1")
    monkeypatch.delenv("STUDIO_USERNAME", raising=False)
    monkeypatch.delenv("STUDIO_PASSWORD", raising=False)
    app_config.reset_settings()

    from app.main import create_app

    with TestClient(create_app()) as test_client:
        yield test_client
    app_config.reset_settings()


@pytest.fixture()
def auth_client(tmp_path, monkeypatch):
    env_file = tmp_path / "lightrag.env"
    env_file.write_text("PORT=9621\n", encoding="utf-8")
    monkeypatch.setenv("LIGHTRAG_ENV_PATH", str(env_file))
    monkeypatch.setenv("LIGHTRAG_API_BASE_URL", "http://127.0.0.1:1")
    monkeypatch.setenv("STUDIO_USERNAME", "admin")
    monkeypatch.setenv("STUDIO_PASSWORD", "adminpass")
    app_config.reset_settings()

    from app.main import create_app

    with TestClient(create_app()) as test_client:
        yield test_client
    app_config.reset_settings()


def test_get_settings_masks_secrets(client):
    data = client.get("/api/settings").json()
    by_key = {s["key"]: s for s in data["settings"]}
    secret = by_key["LIGHTRAG_API_KEY"]
    assert secret["is_set"] is True
    assert "supersecret" not in str(secret["value"])
    assert secret["value"].endswith("e123") or secret["value"] == "(set)"
    # Non-secrets come through as-is.
    assert by_key["PORT"]["value"] == "9621"
    assert data["server_reachable"] is False


def test_get_settings_includes_schema_fields(client):
    data = client.get("/api/settings").json()
    by_key = {s["key"]: s for s in data["settings"]}
    assert by_key["LLM_BINDING"]["type"] == "enum"
    assert by_key["PORT"]["restart_required"] is True
    assert "Server Configuration" in data["categories"]


def test_put_settings_valid(client):
    resp = client.put(
        "/api/settings",
        json={"updates": {"SUMMARY_LANGUAGE": "Russian", "TOP_K": 50}},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert sorted(body["saved"]) == ["SUMMARY_LANGUAGE", "TOP_K"]
    assert body["restart_required"] is True
    assert body["backup"]  # backup was created

    data = client.get("/api/settings").json()
    by_key = {s["key"]: s for s in data["settings"]}
    assert by_key["SUMMARY_LANGUAGE"]["value"] == "Russian"
    assert by_key["TOP_K"]["value"] == "50"


def test_put_settings_rejects_unknown_key(client):
    resp = client.put("/api/settings", json={"updates": {"NOT_A_REAL_KEY": "x"}})
    assert resp.status_code == 422


def test_put_settings_rejects_bad_types(client):
    resp = client.put("/api/settings", json={"updates": {"PORT": "not-a-port"}})
    assert resp.status_code == 422
    resp = client.put(
        "/api/settings", json={"updates": {"LLM_BINDING": "not-a-binding"}}
    )
    assert resp.status_code == 422


def test_put_settings_bool_coercion_and_removal(client):
    resp = client.put(
        "/api/settings", json={"updates": {"SSL": True, "PORT": None}}
    )
    assert resp.status_code == 200
    data = client.get("/api/settings").json()
    by_key = {s["key"]: s for s in data["settings"]}
    assert by_key["SSL"]["value"] == "true"
    assert by_key["PORT"]["is_set"] is False


def test_put_never_echoes_secret_values(client):
    resp = client.put(
        "/api/settings",
        json={"updates": {"LLM_BINDING_API_KEY": "sk-brand-new-secret"}},
    )
    assert resp.status_code == 200
    assert "sk-brand-new-secret" not in resp.text
    data = client.get("/api/settings").json()
    assert "sk-brand-new-secret" not in str(data)


def test_settings_editor_disabled_without_env_path(tmp_path, monkeypatch):
    monkeypatch.delenv("LIGHTRAG_ENV_PATH", raising=False)
    monkeypatch.setenv("LIGHTRAG_API_BASE_URL", "http://127.0.0.1:1")
    app_config.reset_settings()
    from app.main import create_app

    with TestClient(create_app()) as test_client:
        resp = test_client.get("/api/settings")
        assert resp.status_code == 400
        assert "LIGHTRAG_ENV_PATH" in resp.text
    app_config.reset_settings()


# ---- Studio auth ---------------------------------------------------------


def test_auth_required_blocks_anonymous(auth_client):
    assert auth_client.get("/api/settings").status_code == 401
    assert auth_client.get("/api/server/status").status_code == 401
    assert auth_client.get("/lightrag/health").status_code == 401


def test_login_and_authenticated_access(auth_client):
    assert auth_client.get("/api/auth/status").json()["auth_required"] is True

    bad = auth_client.post(
        "/api/auth/login", json={"username": "admin", "password": "wrong"}
    )
    assert bad.status_code == 401

    good = auth_client.post(
        "/api/auth/login", json={"username": "admin", "password": "adminpass"}
    )
    assert good.status_code == 200
    token = good.json()["token"]

    resp = auth_client.get(
        "/api/settings", headers={"Authorization": f"Bearer {token}"}
    )
    assert resp.status_code == 200


def test_garbage_token_rejected(auth_client):
    resp = auth_client.get(
        "/api/settings", headers={"Authorization": "Bearer garbage"}
    )
    assert resp.status_code == 401


# ---- Server control guards -----------------------------------------------


def test_restart_requires_confirm(client):
    resp = client.post("/api/server/restart", json={})
    assert resp.status_code == 400


def test_restart_unconfigured_external_mode_409(client):
    resp = client.post("/api/server/restart", json={"confirm": True})
    assert resp.status_code == 409
    assert "RESTART_COMMAND" in resp.text


def test_server_status_reports_unreachable(client):
    data = client.get("/api/server/status").json()
    assert data["health"]["reachable"] is False
    assert data["process"]["mode"] == "external"
