from __future__ import annotations

from datetime import datetime, timezone
from functools import lru_cache
from typing import Any

from fastapi import HTTPException, status
from google.cloud import firestore

from .auth import ensure_firebase_app
from .config import get_settings


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@lru_cache(maxsize=1)
def get_db() -> firestore.Client:
    ensure_firebase_app()
    settings = get_settings()
    return firestore.Client(
        project=settings.project_id or None,
        database=settings.firestore_database_id,
    )


class FirestoreRepo:
    def __init__(self, collection: str) -> None:
        self._collection = collection

    def _ref(self) -> firestore.CollectionReference:
        return get_db().collection(self._collection)

    @staticmethod
    def _scoped_id(owner_id: str, doc_id: str) -> str:
        clean = doc_id.replace("/", "_")
        prefix = f"{owner_id}__"
        return clean if clean.startswith(prefix) else f"{prefix}{clean}"

    @staticmethod
    def _unscope_id(owner_id: str, raw_id: str) -> str:
        prefix = f"{owner_id}__"
        return raw_id[len(prefix) :] if raw_id.startswith(prefix) else raw_id

    def list_by_owner(self, owner_id: str, *, limit: int = 100) -> list[dict[str, Any]]:
        query = self._ref().where("ownerId", "==", owner_id).limit(limit)
        items: list[dict[str, Any]] = []
        for snap in query.stream():
            data = snap.to_dict() or {}
            data["id"] = self._unscope_id(owner_id, snap.id)
            items.append(data)
        items.sort(key=lambda x: str(x.get("updatedAt") or x.get("createdAt") or ""), reverse=True)
        return items

    def get_owned(self, doc_id: str, owner_id: str) -> dict[str, Any]:
        snap = self._ref().document(self._scoped_id(owner_id, doc_id)).get()
        if not snap.exists:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found.")
        data = snap.to_dict() or {}
        if data.get("ownerId") != owner_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied.")
        data["id"] = self._unscope_id(owner_id, snap.id)
        return data

    def upsert_owned(self, doc_id: str, owner_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        scoped = self._scoped_id(owner_id, doc_id)
        doc_ref = self._ref().document(scoped)
        existing = doc_ref.get()
        if existing.exists:
            current = existing.to_dict() or {}
            if current.get("ownerId") != owner_id:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied.")
        body = {**payload, "ownerId": owner_id}
        body.pop("id", None)
        doc_ref.set(body)
        return {"id": self._unscope_id(owner_id, scoped), **body}

    def delete_owned(self, doc_id: str, owner_id: str) -> None:
        doc_ref = self._ref().document(self._scoped_id(owner_id, doc_id))
        existing = doc_ref.get()
        if not existing.exists:
            return
        current = existing.to_dict() or {}
        if current.get("ownerId") != owner_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied.")
        doc_ref.delete()
