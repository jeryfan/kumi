from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from ..auth import AuthenticatedUser, CurrentUser
from ..db import FirestoreRepo, utc_now_iso
from ..schemas.workspace import WikiPagePayload

router = APIRouter(prefix="/api/docs", tags=["docs"])
_repo = FirestoreRepo("wiki_pages")


@router.get("/pages")
def list_pages(user: AuthenticatedUser = CurrentUser) -> list[dict[str, Any]]:
    return _repo.list_by_owner(user.uid, limit=120)


@router.put("/pages/{page_id}")
def save_page(
    page_id: str,
    payload: WikiPagePayload,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    data = payload.model_dump()
    data["updatedAt"] = utc_now_iso()
    return _repo.upsert_owned(page_id, user.uid, data)


@router.delete("/pages/{page_id}")
def delete_page(page_id: str, user: AuthenticatedUser = CurrentUser) -> dict[str, bool]:
    _repo.delete_owned(page_id, user.uid)
    return {"deleted": True}
