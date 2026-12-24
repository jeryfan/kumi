from __future__ import annotations

import json
import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    project_id: str
    firestore_database_id: str
    static_dir: Path
    port: int
    is_cloud_run: bool


def _load_firebase_json() -> dict[str, str]:
    base = Path(__file__).resolve().parent.parent
    for candidate in (base / "firebase-applet-config.json", base.parent / "firebase-applet-config.json"):
        if candidate.is_file():
            data = json.loads(candidate.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return {str(k): str(v) for k, v in data.items()}
    return {}


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    cfg = _load_firebase_json()
    base = Path(__file__).resolve().parent.parent
    static_dir = base / "static"
    if not static_dir.is_dir():
        fallback = base.parent / "dist-playground"
        if fallback.is_dir():
            static_dir = fallback
    return Settings(
        project_id=os.getenv("GOOGLE_CLOUD_PROJECT") or cfg.get("projectId", ""),
        firestore_database_id=os.getenv("FIRESTORE_DATABASE_ID") or cfg.get("firestoreDatabaseId", "kumi-studio-db"),
        static_dir=static_dir,
        port=int(os.getenv("PORT", "8080")),
        is_cloud_run=bool(os.getenv("K_SERVICE")),
    )
