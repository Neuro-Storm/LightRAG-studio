# LightRAG Studio

A standalone, extended web interface for [LightRAG](https://github.com/HKUDS/LightRAG):
everything the bundled WebUI does — documents, retrieval chat, knowledge graph — plus what it
doesn't: **full configuration management for all ~300 `.env` settings**, server monitoring, and
process lifecycle control.

LightRAG Studio is a **third-party application**. It does not modify LightRAG in any way and
talks to an unmodified `lightrag-server` exclusively through its public REST API.

## Features

- **Settings editor** — every setting documented in LightRAG's `env.example`, parsed into a
  categorized, searchable, schema-driven UI (bool toggles, enum selects, numbers, secrets).
  Changes are written surgically to the LightRAG `.env` (only touched keys change; comments and
  ordering are preserved; a timestamped backup is created before every save). Since LightRAG
  exposes no hot-reload API, every change is restart-required — the Studio makes that a
  one-click "Save & Restart" when it manages the server process.
- **Dashboard** — live `/health` snapshot: models, per-role LLM configuration, storage backends,
  pipeline state, plus start/stop/restart controls and a live server log tail (managed mode).
- **Documents** — paginated status table, upload, input-dir scan, pipeline monitor, delete.
- **Retrieval** — streaming chat over `/query/stream` with mode/top_k/reference controls.
- **Graph** — sigma.js knowledge-graph viewer with label search and node/edge inspection.
- **Single login** — the Studio has its own auth; LightRAG credentials (API key or account) stay
  server-side in the Studio backend, which reverse-proxies all LightRAG API calls.

## Architecture

```
Browser ──> Studio backend (FastAPI, :9700) ──> LightRAG REST API (:9621, unmodified)
                    │                     └──> LightRAG .env  (read/write + backups)
                    └──> lightrag-server process (spawn/stop/restart, managed mode)
```

## Quick start

```bash
# Backend
cd backend
python -m venv .venv && . .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -e .
cp .env.example .env                              # then edit: LIGHTRAG_ENV_PATH etc.
lightrag-studio                                   # serves API + built frontend on :9700

# Frontend (only needed for development or first build)
cd ../frontend
bun install                                       # or npm install
bun run build                                     # backend serves frontend/dist automatically
# dev mode with hot reload instead:  bun run dev  (proxies /api + /lightrag to :9700)
```

Minimal backend `.env`:

```ini
LIGHTRAG_API_BASE_URL=http://localhost:9621
LIGHTRAG_API_KEY=your-lightrag-api-key
LIGHTRAG_ENV_PATH=/path/to/LightRAG/.env
STUDIO_USERNAME=admin
STUDIO_PASSWORD=change-me
# optional, enables one-click apply:
PROCESS_MODE=managed
LIGHTRAG_START_COMMAND=/path/to/LightRAG/.venv/bin/lightrag-server
LIGHTRAG_START_CWD=/path/to/LightRAG
```

## Tests

```bash
cd backend && pip install -e ".[test]" && pytest
```

## Extracting to its own repository

This directory is fully self-contained (no imports from the `lightrag` package, own dependency
trees). To move it to a dedicated GitHub repository:

```bash
# from the LightRAG repo root
git subtree split -P lightrag-studio -b lightrag-studio-standalone
mkdir ../lightrag-studio && cd ../lightrag-studio && git init
git pull ../LightRAG lightrag-studio-standalone
gh repo create lightrag-studio --private --source=. --push
```

(or simply copy the directory and `git init`.)

## Notes & limitations

- The vendored `backend/vendor/env.example` is the settings schema source. When LightRAG adds
  new settings, refresh it from the LightRAG repo (or point `LIGHTRAG_ENV_EXAMPLE_PATH` at a
  live checkout).
- All settings are restart-required because LightRAG exposes no runtime-config API. The
  internal hot-reload machinery exists in LightRAG's core (`update_llm_role_config`,
  `addon_params`) — if it is ever exposed over HTTP, the Studio's per-setting
  `restart_required` flag is ready for it.
- Restarting interrupts in-flight queries and document processing; the Studio always asks for
  typed confirmation and never restarts on its own.
