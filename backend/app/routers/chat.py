from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from ..auth import AuthenticatedUser, CurrentUser
from ..db import FirestoreRepo, utc_now_iso
from ..schemas.workspace import ChatMessagePayload, ChatReplyRequest

router = APIRouter(prefix="/api/chat", tags=["chat"])
_repo = FirestoreRepo("chat_messages")


@router.get("/messages")
def list_messages(user: AuthenticatedUser = CurrentUser) -> list[dict[str, Any]]:
    items = _repo.list_by_owner(user.uid, limit=200)
    items.sort(key=lambda m: str(m.get("createdAt") or ""))
    return items


@router.put("/messages/{message_id}")
def save_message(
    message_id: str,
    payload: ChatMessagePayload,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    data = payload.model_dump()
    data["createdAt"] = utc_now_iso()
    return _repo.upsert_owned(message_id, user.uid, data)


@router.post("/messages/{message_id}/replies")
def add_reply(
    message_id: str,
    req: ChatReplyRequest,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    msg = _repo.get_owned(message_id, user.uid)
    replies = list(msg.get("replies") or [])
    replies.append(
        {
            "id": f"rep-{len(replies) + 1}-{utc_now_iso()}",
            "authorName": req.authorName,
            "authorInitials": req.authorInitials,
            "body": req.body,
            "createdAt": utc_now_iso(),
        }
    )
    msg["replies"] = replies
    return _repo.upsert_owned(message_id, user.uid, msg)


@router.delete("/messages/{message_id}")
def delete_message(message_id: str, user: AuthenticatedUser = CurrentUser) -> dict[str, bool]:
    _repo.delete_owned(message_id, user.uid)
    return {"deleted": True}
