"""Read/write the LightRAG .env file surgically.

Writes go through python-dotenv's set_key/unset_key, which preserve comments,
ordering, and untouched lines. Every mutating save first copies the current
file to `.env.bak.<timestamp>`, applies all changes to a temp copy, and
atomically replaces the original — a crash mid-save never leaves a
half-written .env behind.
"""

from __future__ import annotations

import os
import shutil
import tempfile
from datetime import datetime
from pathlib import Path

from dotenv import dotenv_values, set_key, unset_key


class EnvStoreError(Exception):
    pass


class EnvStore:
    def __init__(self, path: str | Path):
        self.path = Path(path)

    def exists(self) -> bool:
        return self.path.is_file()

    def get_all(self) -> dict[str, str]:
        if not self.exists():
            return {}
        return {
            k: (v if v is not None else "")
            for k, v in dotenv_values(self.path).items()
        }

    def backup(self) -> Path | None:
        if not self.exists():
            return None
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        backup_path = self.path.with_name(f"{self.path.name}.bak.{stamp}")
        # Avoid clobbering when two saves land within the same second.
        counter = 0
        while backup_path.exists():
            counter += 1
            backup_path = self.path.with_name(
                f"{self.path.name}.bak.{stamp}.{counter}"
            )
        shutil.copy2(self.path, backup_path)
        return backup_path

    def set_many(self, updates: dict[str, str | None]) -> Path | None:
        """Apply updates ({key: value} to set, {key: None} to remove).

        Returns the backup path (None when the .env didn't exist yet).
        """
        if not updates:
            return None
        parent = self.path.parent
        if not parent.is_dir():
            raise EnvStoreError(f"Directory does not exist: {parent}")

        backup_path = self.backup()

        fd, tmp_name = tempfile.mkstemp(
            prefix=f".{self.path.name}.", suffix=".tmp", dir=parent
        )
        os.close(fd)
        tmp = Path(tmp_name)
        try:
            if self.exists():
                shutil.copy2(self.path, tmp)
            for key, value in updates.items():
                if value is None:
                    unset_key(tmp, key)
                else:
                    set_key(tmp, key, value, quote_mode="auto")
            os.replace(tmp, self.path)
        except Exception:
            tmp.unlink(missing_ok=True)
            raise
        return backup_path
