from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from typing import Any

from fastapi import WebSocket


@dataclass
class _RoomState:
    sockets: set[WebSocket] = field(default_factory=set)
    latest_graph: dict[str, Any] | None = None
    latest_meta: dict[str, Any] | None = None
    members: dict[WebSocket, dict[str, Any]] = field(default_factory=dict)


class WorkflowCollabHub:
    def __init__(self) -> None:
        self._rooms: dict[str, _RoomState] = {}
        self._lock = asyncio.Lock()

    async def join(self, room_id: str, ws: WebSocket) -> None:
        await ws.accept()
        async with self._lock:
            room = self._rooms.setdefault(room_id, _RoomState())
            room.sockets.add(ws)
            snapshot_graph = room.latest_graph
            snapshot_meta = room.latest_meta
        if snapshot_graph is not None:
            await ws.send_json(snapshot_graph)
        if snapshot_meta is not None:
            await ws.send_json(snapshot_meta)

    async def leave(self, room_id: str, ws: WebSocket) -> None:
        async with self._lock:
            room = self._rooms.get(room_id)
            if not room:
                return
            room.sockets.discard(ws)
            if not room.sockets:
                self._rooms.pop(room_id, None)

    async def broadcast(self, room_id: str, sender: WebSocket, message: dict[str, Any]) -> None:
        kind = message.get("kind")
        async with self._lock:
            room = self._rooms.get(room_id)
            if not room:
                return
            if kind == "graph":
                room.latest_graph = message
            elif kind == "meta":
                room.latest_meta = message
            elif kind == "sync-state":
                if isinstance(message.get("graph"), dict):
                    room.latest_graph = {
                        "kind": "graph",
                        "senderId": message.get("senderId", ""),
                        "graph": message["graph"],
                    }
                if isinstance(message.get("meta"), dict):
                    room.latest_meta = {
                        "kind": "meta",
                        "senderId": message.get("senderId", ""),
                        "meta": message["meta"],
                    }
            targets = [sock for sock in room.sockets if sock is not sender]

        await self._send_to_targets(room_id, targets, message)

    async def _send_to_targets(
        self,
        room_id: str,
        targets: list[WebSocket],
        message: dict[str, Any],
    ) -> None:
        stale: list[WebSocket] = []
        for sock in targets:
            try:
                await sock.send_json(message)
            except Exception:
                stale.append(sock)
        if stale:
            async with self._lock:
                room = self._rooms.get(room_id)
                if room:
                    for sock in stale:
                        room.sockets.discard(sock)
                        room.members.pop(sock, None)
                    if not room.sockets:
                        self._rooms.pop(room_id, None)


class ChatRealtimeHub:
    def __init__(self) -> None:
        self._rooms: dict[str, _RoomState] = {}
        self._lock = asyncio.Lock()

    async def join(self, room_id: str, ws: WebSocket, member: dict[str, Any] | None = None) -> None:
        await ws.accept()
        async with self._lock:
            room = self._rooms.setdefault(room_id, _RoomState())
            room.sockets.add(ws)
            if member:
                room.members[ws] = member
            members = list(room.members.values())
            targets = list(room.sockets)
        await self._send_to_targets(room_id, targets, {"kind": "presence", "roomId": room_id, "members": members})

    async def leave(self, room_id: str, ws: WebSocket) -> None:
        async with self._lock:
            room = self._rooms.get(room_id)
            if not room:
                return
            room.sockets.discard(ws)
            room.members.pop(ws, None)
            members = list(room.members.values())
            targets = list(room.sockets)
            if not room.sockets:
                self._rooms.pop(room_id, None)
        if targets:
            await self._send_to_targets(room_id, targets, {"kind": "presence", "roomId": room_id, "members": members})

    async def broadcast(self, room_id: str, sender: WebSocket, message: dict[str, Any]) -> None:
        async with self._lock:
            room = self._rooms.get(room_id)
            if not room:
                return
            if message.get("kind") == "presence" and isinstance(message.get("member"), dict):
                room.members[sender] = message["member"]
                payload: dict[str, Any] = {
                    "kind": "presence",
                    "roomId": room_id,
                    "members": list(room.members.values()),
                }
                targets = list(room.sockets)
            else:
                payload = message
                targets = [sock for sock in room.sockets if sock is not sender]
        await self._send_to_targets(room_id, targets, payload)

    async def broadcast_event(self, room_id: str, event: dict[str, Any]) -> None:
        async with self._lock:
            room = self._rooms.get(room_id)
            if not room:
                return
            targets = list(room.sockets)
        await self._send_to_targets(room_id, targets, event)

    async def _send_to_targets(
        self,
        room_id: str,
        targets: list[WebSocket],
        message: dict[str, Any],
    ) -> None:
        stale: list[WebSocket] = []
        for sock in targets:
            try:
                await sock.send_json(message)
            except Exception:
                stale.append(sock)
        if stale:
            async with self._lock:
                room = self._rooms.get(room_id)
                if room:
                    for sock in stale:
                        room.sockets.discard(sock)
                        room.members.pop(sock, None)
                    if not room.sockets:
                        self._rooms.pop(room_id, None)


collab_hub = WorkflowCollabHub()
chat_hub = ChatRealtimeHub()
