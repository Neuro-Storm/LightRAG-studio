"""LightRAG server lifecycle control.

Two modes (PROCESS_MODE):

- managed:  the Studio spawns lightrag-server itself (LIGHTRAG_START_COMMAND),
            captures its stdout/stderr into a ring buffer (live-tailed over a
            WebSocket), and can start/stop/restart it. This is what makes
            "apply settings" a one-click operation despite every LightRAG
            setting being restart-required.
- external: the process belongs to something else (docker, systemd, a
            terminal). The Studio can only run RESTART_COMMAND if the operator
            configured one; otherwise the UI just marks "restart required".

Nothing here ever restarts the server without an explicit API call, and the
restart endpoint requires an explicit confirmation flag.
"""

from __future__ import annotations

import asyncio
import os
import signal
import time
from collections import deque
from dataclasses import dataclass

from .config import StudioSettings


@dataclass
class CommandResult:
    command: str
    returncode: int
    output: str


class ProcessManager:
    def __init__(self, settings: StudioSettings):
        self.settings = settings
        self._proc: asyncio.subprocess.Process | None = None
        self._started_at: float | None = None
        self._log: deque[str] = deque(maxlen=2000)
        self._subscribers: set[asyncio.Queue[str]] = set()
        self._reader_task: asyncio.Task | None = None
        self._lock = asyncio.Lock()

    # ---- status ---------------------------------------------------------

    @property
    def mode(self) -> str:
        return self.settings.process_mode

    def is_running(self) -> bool:
        return self._proc is not None and self._proc.returncode is None

    def status(self) -> dict:
        return {
            "mode": self.mode,
            "managed_running": self.is_running(),
            "pid": self._proc.pid if self.is_running() else None,
            "uptime_seconds": (
                round(time.monotonic() - self._started_at)
                if self.is_running() and self._started_at
                else None
            ),
            "can_start": self.mode == "managed"
            and bool(self.settings.lightrag_start_command),
            "can_restart": (
                self.mode == "managed"
                and bool(self.settings.lightrag_start_command)
            )
            or (self.mode == "external" and bool(self.settings.restart_command)),
            "log_lines": len(self._log),
        }

    # ---- logs -----------------------------------------------------------

    def log_snapshot(self) -> list[str]:
        return list(self._log)

    def subscribe(self) -> asyncio.Queue[str]:
        q: asyncio.Queue[str] = asyncio.Queue(maxsize=1000)
        self._subscribers.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue[str]) -> None:
        self._subscribers.discard(q)

    def _emit(self, line: str) -> None:
        self._log.append(line)
        for q in list(self._subscribers):
            try:
                q.put_nowait(line)
            except asyncio.QueueFull:
                # Slow consumer: drop for that consumer, keep the server alive.
                pass

    async def _read_output(self, proc: asyncio.subprocess.Process) -> None:
        assert proc.stdout is not None
        while True:
            raw = await proc.stdout.readline()
            if not raw:
                break
            self._emit(raw.decode("utf-8", errors="replace").rstrip("\n"))
        code = await proc.wait()
        self._emit(f"[studio] lightrag-server exited with code {code}")

    # ---- lifecycle ------------------------------------------------------

    async def start(self) -> dict:
        if self.mode != "managed":
            raise ProcessError(
                409, "PROCESS_MODE is 'external'; the Studio does not own the process"
            )
        if not self.settings.lightrag_start_command:
            raise ProcessError(409, "LIGHTRAG_START_COMMAND is not configured")
        async with self._lock:
            if self.is_running():
                raise ProcessError(409, "lightrag-server is already running")
            self._emit(
                f"[studio] starting: {self.settings.lightrag_start_command}"
            )
            # start_new_session puts the shell AND everything it spawns into
            # a dedicated process group, so stop() can signal the whole tree.
            # Killing only the `sh -c` wrapper would orphan the actual
            # lightrag-server, which then keeps the port and serves stale
            # configuration forever.
            self._proc = await asyncio.create_subprocess_shell(
                self.settings.lightrag_start_command,
                cwd=self.settings.lightrag_start_cwd or None,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.STDOUT,
                start_new_session=True,
            )
            self._started_at = time.monotonic()
            self._reader_task = asyncio.create_task(self._read_output(self._proc))
            # Surface immediate crashes (bad command, port in use) in the
            # start response instead of pretending the server is up.
            await asyncio.sleep(1.5)
            if self._proc.returncode is not None:
                tail = "\n".join(self.log_snapshot()[-5:])
                raise ProcessError(
                    502,
                    f"lightrag-server exited immediately "
                    f"(code {self._proc.returncode}): {tail}",
                )
        return self.status()

    async def stop(self, timeout: float = 20.0) -> dict:
        if self.mode != "managed":
            raise ProcessError(
                409, "PROCESS_MODE is 'external'; the Studio does not own the process"
            )
        async with self._lock:
            if not self.is_running():
                raise ProcessError(409, "lightrag-server is not running")
            proc = self._proc
            assert proc is not None
            self._emit("[studio] stopping (SIGTERM to process group)...")
            self._signal_group(proc, signal.SIGTERM)
            try:
                await asyncio.wait_for(proc.wait(), timeout=timeout)
            except asyncio.TimeoutError:
                self._emit(f"[studio] no exit after {timeout}s, SIGKILL")
                self._signal_group(proc, signal.SIGKILL)
                await proc.wait()
        return self.status()

    @staticmethod
    def _signal_group(proc: asyncio.subprocess.Process, sig: signal.Signals) -> None:
        """Signal the whole process group (shell + real server), not just the shell."""
        try:
            os.killpg(os.getpgid(proc.pid), sig)
        except (ProcessLookupError, PermissionError, OSError):
            try:
                proc.send_signal(sig)
            except ProcessLookupError:
                pass

    async def restart(self) -> dict | CommandResult:
        if self.mode == "managed":
            if self.is_running():
                await self.stop()
            return await self.start()
        # external mode
        if not self.settings.restart_command:
            raise ProcessError(
                409,
                "RESTART_COMMAND is not configured; restart the LightRAG "
                "server manually to apply saved settings",
            )
        self._emit(f"[studio] running restart command: {self.settings.restart_command}")
        proc = await asyncio.create_subprocess_shell(
            self.settings.restart_command,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
        )
        out, _ = await proc.communicate()
        output = out.decode("utf-8", errors="replace")
        for line in output.splitlines():
            self._emit(f"[restart] {line}")
        result = CommandResult(
            command=self.settings.restart_command,
            returncode=proc.returncode or 0,
            output=output[-8000:],
        )
        if result.returncode != 0:
            raise ProcessError(
                502, f"restart command failed ({result.returncode}): {result.output[-500:]}"
            )
        return result

    async def shutdown(self) -> None:
        """Studio is shutting down; take the managed child with it."""
        if self.mode == "managed" and self.is_running():
            try:
                await self.stop()
            except ProcessError:
                pass
        if self._reader_task:
            self._reader_task.cancel()


class ProcessError(Exception):
    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail
