from __future__ import annotations

import time
from typing import Any

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect

from ..auth import AuthenticatedUser, CurrentUser
from ..db import FirestoreRepo, is_app_bootstrapped, mark_app_bootstrapped, utc_now_iso
from ..schemas.workspace import (
    ChatChannelPayload,
    ChatMessagePayload,
    ChatReactionRequest,
    ChatReplyRequest,
)
from ..services import chat_hub
from ..services.seed_data import starter_chat_channels, starter_chat_messages

router = APIRouter(prefix="/api/chat", tags=["chat"])
ws_router = APIRouter(tags=["chat-ws"])
_channels_repo = FirestoreRepo("chat_channels")
_messages_repo = FirestoreRepo("chat_messages")


def _sort_channels(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    items.sort(key=lambda c: (0 if c.get("kind") == "channel" else 1, str(c.get("name") or "").lower()))
    return items


@router.get("/channels")
def list_channels(user: AuthenticatedUser = CurrentUser) -> list[dict[str, Any]]:
    return _sort_channels(_channels_repo.list_by_owner(user.uid, limit=100))


@router.put("/channels/{channel_id}")
async def save_channel(
    channel_id: str,
    payload: ChatChannelPayload,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    existing = _channels_repo.get_owned_or_none(channel_id, user.uid)
    now = utc_now_iso()
    data = payload.model_dump(exclude_none=True)
    data["createdAt"] = str(existing.get("createdAt")) if existing and existing.get("createdAt") else now
    data["updatedAt"] = now
    saved = _channels_repo.upsert_owned(channel_id, user.uid, data)
    await chat_hub.broadcast_event(user.uid, {"kind": "channel_update", "channel": saved})
    return saved


@router.delete("/channels/{channel_id}")
async def delete_channel(
    channel_id: str,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, bool]:
    _channels_repo.delete_owned(channel_id, user.uid)
    await chat_hub.broadcast_event(user.uid, {"kind": "channel_delete", "channelId": channel_id})
    return {"deleted": True}


@router.post("/bootstrap")
def bootstrap_chat(user: AuthenticatedUser = CurrentUser) -> dict[str, Any]:
    existing_channels = _channels_repo.list_by_owner(user.uid, limit=100)
    existing_messages = _messages_repo.list_by_owner(user.uid, limit=250)
    if existing_channels or is_app_bootstrapped(user.uid, "chat"):
        if not is_app_bootstrapped(user.uid, "chat"):
            mark_app_bootstrapped(user.uid, "chat")
        existing_messages.sort(key=lambda m: str(m.get("createdAt") or ""))
        return {
            "bootstrapped": False,
            "channels": _sort_channels(existing_channels),
            "messages": existing_messages,
        }

    now = utc_now_iso()
    channels = [_channels_repo.upsert_owned(str(ch["id"]), user.uid, ch) for ch in starter_chat_channels(now)]
    messages = [_messages_repo.upsert_owned(str(msg["id"]), user.uid, msg) for msg in starter_chat_messages(now)]
    mark_app_bootstrapped(user.uid, "chat")
    messages.sort(key=lambda m: str(m.get("createdAt") or ""))
    return {
        "bootstrapped": True,
        "channels": _sort_channels(channels),
        "messages": messages,
    }


@router.get("/messages")
def list_messages(
    channel_id: str | None = Query(default=None, alias="channelId"),
    q: str | None = Query(default=None),
    pinned: bool | None = Query(default=None),
    user: AuthenticatedUser = CurrentUser,
) -> list[dict[str, Any]]:
    items = _messages_repo.list_by_owner(user.uid, limit=300)
    if channel_id:
        items = [m for m in items if str(m.get("channelId") or "") == channel_id]
    if pinned is not None:
        items = [m for m in items if bool(m.get("pinned", False)) == pinned]
    if q and q.strip():
        needle = q.strip().lower()
        matched: list[dict[str, Any]] = []
        for m in items:
            haystack_parts = [
                str(m.get("body") or ""),
                str(m.get("authorName") or ""),
                str((m.get("attachment") or {}).get("name") or "") if isinstance(m.get("attachment"), dict) else "",
                " ".join(str(r.get("body") or "") for r in (m.get("replies") or []) if isinstance(r, dict)),
            ]
            if needle in " ".join(haystack_parts).lower():
                matched.append(m)
        items = matched
    items.sort(key=lambda m: str(m.get("createdAt") or ""))
    return items


@router.put("/messages/{message_id}")
async def save_message(
    message_id: str,
    payload: ChatMessagePayload,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    existing = _messages_repo.get_owned_or_none(message_id, user.uid)
    now = utc_now_iso()
    data = payload.model_dump(exclude_none=True)
    if existing:
        data["channelId"] = str(existing.get("channelId") or payload.channelId)
        data["createdAt"] = str(existing.get("createdAt") or now)
        if payload.body != existing.get("body"):
            data["editedAt"] = now
        elif existing.get("editedAt"):
            data["editedAt"] = existing["editedAt"]
        if not data.get("authorId") and existing.get("authorId"):
            data["authorId"] = existing["authorId"]
    else:
        data["createdAt"] = now
        data["authorId"] = payload.authorId or user.uid

    saved = _messages_repo.upsert_owned(message_id, user.uid, data)
    await chat_hub.broadcast_event(user.uid, {"kind": "message", "message": saved})
    return saved


@router.post("/messages/{message_id}/replies")
async def add_reply(
    message_id: str,
    req: ChatReplyRequest,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    msg = _messages_repo.get_owned(message_id, user.uid)
    replies = list(msg.get("replies") or [])
    reply = {
        "id": f"rep-{int(time.time() * 1000)}-{len(replies) + 1}",
        "authorId": user.uid,
        "authorName": req.authorName,
        "authorInitials": req.authorInitials,
        "body": req.body,
        "createdAt": utc_now_iso(),
    }
    replies.append(reply)
    msg["replies"] = replies[-200:]
    saved = _messages_repo.upsert_owned(message_id, user.uid, msg)
    await chat_hub.broadcast_event(
        user.uid,
        {"kind": "reply", "channelId": saved.get("channelId"), "messageId": message_id, "reply": reply, "message": saved},
    )
    return saved


@router.post("/messages/{message_id}/reactions")
async def toggle_reaction(
    message_id: str,
    req: ChatReactionRequest,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    msg = _messages_repo.get_owned(message_id, user.uid)
    actor_id = (req.userId or user.uid).strip()
    emoji = req.emoji.strip()
    raw_reactions = list(msg.get("reactions") or [])

    normalized: list[dict[str, Any]] = []
    found = False
    for entry in raw_reactions:
        if not isinstance(entry, dict) or not entry.get("emoji"):
            continue
        cur_emoji = str(entry["emoji"])
        users = [str(u) for u in (entry.get("users") or []) if str(u).strip()]
        if cur_emoji == emoji:
            found = True
            if actor_id in users:
                users = [u for u in users if u != actor_id]
            else:
                users.append(actor_id)
            if users:
                normalized.append({"emoji": cur_emoji, "count": len(users), "users": users})
        else:
            count = len(users) if users else int(entry.get("count") or 1)
            if count > 0:
                normalized.append({"emoji": cur_emoji, "count": count, "users": users})

    if not found:
        normalized.append({"emoji": emoji, "count": 1, "users": [actor_id]})

    msg["reactions"] = normalized[:50]
    saved = _messages_repo.upsert_owned(message_id, user.uid, msg)
    await chat_hub.broadcast_event(
        user.uid,
        {"kind": "reaction", "channelId": saved.get("channelId"), "messageId": message_id, "reactions": saved["reactions"]},
    )
    return saved


@router.delete("/messages/{message_id}")
async def delete_message(
    message_id: str,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, bool]:
    existing = _messages_repo.get_owned_or_none(message_id, user.uid)
    _messages_repo.delete_owned(message_id, user.uid)
    await chat_hub.broadcast_event(
        user.uid,
        {"kind": "delete", "messageId": message_id, "channelId": existing.get("channelId") if existing else None},
    )
    return {"deleted": True}


@ws_router.websocket("/api/ws/chat/{room_id}")
async def chat_room_socket(websocket: WebSocket, room_id: str) -> None:
    clean_room = room_id[:80]
    await chat_hub.join(clean_room, websocket)
    try:
        while True:
            message = await websocket.receive_json()
            if isinstance(message, dict):
                await chat_hub.broadcast(clean_room, websocket, message)
    except WebSocketDisconnect:
        await chat_hub.leave(clean_room, websocket)
    except Exception:
        await chat_hub.leave(clean_room, websocket)
