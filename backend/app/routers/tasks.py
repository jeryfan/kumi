from __future__ import annotations

import time
from typing import Any

from fastapi import APIRouter

from ..auth import AuthenticatedUser, CurrentUser
from ..db import FirestoreRepo, is_app_bootstrapped, mark_app_bootstrapped, utc_now_iso
from ..schemas.workspace import WorkTaskCommentRequest, WorkTaskMoveRequest, WorkTaskPayload
from ..services.seed_data import starter_tasks

router = APIRouter(prefix="/api/tasks", tags=["tasks"])
_repo = FirestoreRepo("tasks")


def _sort_tasks(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    items.sort(key=lambda t: (float(t.get("order") or 0), str(t.get("updatedAt") or "")))
    return items


def _initials_from_name(name: str) -> str:
    parts = [p for p in name.strip().split() if p]
    if not parts:
        return "YO"
    if len(parts) == 1:
        return parts[0][:2].upper()
    return f"{parts[0][0]}{parts[-1][0]}".upper()


@router.get("")
def list_tasks(user: AuthenticatedUser = CurrentUser) -> list[dict[str, Any]]:
    return _sort_tasks(_repo.list_by_owner(user.uid, limit=200))


@router.post("/bootstrap")
def bootstrap_tasks(user: AuthenticatedUser = CurrentUser) -> dict[str, Any]:
    existing = _repo.list_by_owner(user.uid, limit=200)
    if existing or is_app_bootstrapped(user.uid, "tasks"):
        if not is_app_bootstrapped(user.uid, "tasks"):
            mark_app_bootstrapped(user.uid, "tasks")
        return {"bootstrapped": False, "tasks": _sort_tasks(existing)}

    now = utc_now_iso()
    created: list[dict[str, Any]] = []
    for item in starter_tasks(now):
        tid = str(item["id"])
        created.append(_repo.upsert_owned(tid, user.uid, item))
    mark_app_bootstrapped(user.uid, "tasks")
    return {"bootstrapped": True, "tasks": _sort_tasks(created)}


@router.put("/{task_id}")
def save_task(
    task_id: str,
    payload: WorkTaskPayload,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    existing = _repo.get_owned_or_none(task_id, user.uid)
    data = payload.model_dump(exclude_none=True)
    if existing and existing.get("identifier"):
        data["identifier"] = existing["identifier"]
    data["updatedAt"] = utc_now_iso()
    return _repo.upsert_owned(task_id, user.uid, data)


@router.patch("/{task_id}/move")
def move_task(
    task_id: str,
    req: WorkTaskMoveRequest,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    task = _repo.get_owned(task_id, user.uid)
    task["status"] = req.status
    task["order"] = req.order
    if req.sprint is not None:
        task["sprint"] = req.sprint
    task["updatedAt"] = utc_now_iso()
    return _repo.upsert_owned(task_id, user.uid, task)


@router.post("/{task_id}/comments")
def add_task_comment(
    task_id: str,
    req: WorkTaskCommentRequest,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    task = _repo.get_owned(task_id, user.uid)
    comments = list(task.get("comments") or [])
    author_name = (req.authorName or user.name or (user.email.split("@")[0] if user.email else "You")).strip() or "You"
    initials = (req.authorInitials or _initials_from_name(author_name))[:4]
    now = utc_now_iso()
    comment = {
        "id": f"cmt-{int(time.time() * 1000)}-{len(comments) + 1}",
        "authorName": author_name,
        "authorInitials": initials,
        "body": req.body.strip(),
        "createdAt": now,
    }
    comments.append(comment)
    task["comments"] = comments[-100:]
    task["updatedAt"] = now
    return _repo.upsert_owned(task_id, user.uid, task)


@router.delete("/{task_id}")
def delete_task(task_id: str, user: AuthenticatedUser = CurrentUser) -> dict[str, bool]:
    _repo.delete_owned(task_id, user.uid)
    return {"deleted": True}
