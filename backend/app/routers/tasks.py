from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from ..auth import AuthenticatedUser, CurrentUser
from ..db import FirestoreRepo, utc_now_iso
from ..schemas.workspace import WorkTaskPayload

router = APIRouter(prefix="/api/tasks", tags=["tasks"])
_repo = FirestoreRepo("tasks")


@router.get("")
def list_tasks(user: AuthenticatedUser = CurrentUser) -> list[dict[str, Any]]:
    return _repo.list_by_owner(user.uid, limit=200)


@router.put("/{task_id}")
def save_task(
    task_id: str,
    payload: WorkTaskPayload,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    data = payload.model_dump()
    data["updatedAt"] = utc_now_iso()
    return _repo.upsert_owned(task_id, user.uid, data)


@router.delete("/{task_id}")
def delete_task(task_id: str, user: AuthenticatedUser = CurrentUser) -> dict[str, bool]:
    _repo.delete_owned(task_id, user.uid)
    return {"deleted": True}
