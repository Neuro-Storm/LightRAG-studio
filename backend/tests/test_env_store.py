from app.env_store import EnvStore

SAMPLE = """### Server Configuration
HOST=0.0.0.0
PORT=9621
# WORKERS=2

### LLM
LLM_BINDING=ollama
LLM_MODEL=mistral-nemo:latest
"""


def make_store(tmp_path):
    env = tmp_path / ".env"
    env.write_text(SAMPLE, encoding="utf-8")
    return EnvStore(env)


def test_get_all(tmp_path):
    store = make_store(tmp_path)
    values = store.get_all()
    assert values["HOST"] == "0.0.0.0"
    assert values["PORT"] == "9621"
    assert "WORKERS" not in values  # commented out


def test_set_many_touches_only_changed_keys(tmp_path):
    store = make_store(tmp_path)
    store.set_many({"PORT": "9700"})
    text = store.path.read_text(encoding="utf-8")
    # Untouched lines are byte-identical.
    assert "HOST=0.0.0.0\n" in text
    assert "# WORKERS=2\n" in text
    assert "### Server Configuration\n" in text
    assert "LLM_MODEL=mistral-nemo:latest\n" in text
    assert store.get_all()["PORT"] == "9700"


def test_set_many_adds_new_key(tmp_path):
    store = make_store(tmp_path)
    store.set_many({"SUMMARY_LANGUAGE": "Russian"})
    assert store.get_all()["SUMMARY_LANGUAGE"] == "Russian"
    # Existing content preserved.
    assert store.get_all()["HOST"] == "0.0.0.0"


def test_set_many_removes_key_with_none(tmp_path):
    store = make_store(tmp_path)
    store.set_many({"PORT": None})
    assert "PORT" not in store.get_all()
    assert store.get_all()["HOST"] == "0.0.0.0"


def test_backup_created_before_write(tmp_path):
    store = make_store(tmp_path)
    backup = store.set_many({"PORT": "1"})
    assert backup is not None and backup.exists()
    assert backup.read_text(encoding="utf-8") == SAMPLE
    backups = list(tmp_path.glob(".env.bak.*"))
    assert len(backups) == 1


def test_two_backups_do_not_clobber(tmp_path):
    store = make_store(tmp_path)
    b1 = store.set_many({"PORT": "1"})
    b2 = store.set_many({"PORT": "2"})
    assert b1 != b2
    assert len(list(tmp_path.glob(".env.bak.*"))) == 2


def test_create_env_when_missing(tmp_path):
    store = EnvStore(tmp_path / ".env")
    assert not store.exists()
    backup = store.set_many({"HOST": "127.0.0.1"})
    assert backup is None  # nothing to back up
    assert store.get_all() == {"HOST": "127.0.0.1"}


def test_empty_updates_are_a_noop(tmp_path):
    store = make_store(tmp_path)
    before = store.path.read_text(encoding="utf-8")
    assert store.set_many({}) is None
    assert store.path.read_text(encoding="utf-8") == before
    assert not list(tmp_path.glob(".env.bak.*"))


def test_values_with_spaces_and_quotes(tmp_path):
    store = make_store(tmp_path)
    store.set_many({"WEBUI_TITLE": "My Graph KB"})
    assert store.get_all()["WEBUI_TITLE"] == "My Graph KB"
