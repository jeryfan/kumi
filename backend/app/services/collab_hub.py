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


collab_hub = WorkflowCollabHub()
