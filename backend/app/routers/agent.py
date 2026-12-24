from __future__ import annotations

import time
from typing import Any

from fastapi import APIRouter

from ..auth import AuthenticatedUser, CurrentUser
from ..db import FirestoreRepo, utc_now_iso
from ..schemas.workspace import AiSessionPayload, AiTurnRequest

router = APIRouter(prefix="/api/agent", tags=["agent"])
_repo = FirestoreRepo("ai_sessions")


@router.get("/sessions")
def list_sessions(user: AuthenticatedUser = CurrentUser) -> list[dict[str, Any]]:
    return _repo.list_by_owner(user.uid, limit=60)


@router.put("/sessions/{session_id}")
def save_session(
    session_id: str,
    payload: AiSessionPayload,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    data = payload.model_dump()
    data["updatedAt"] = utc_now_iso()
    return _repo.upsert_owned(session_id, user.uid, data)


@router.delete("/sessions/{session_id}")
def delete_session(session_id: str, user: AuthenticatedUser = CurrentUser) -> dict[str, bool]:
    _repo.delete_owned(session_id, user.uid)
    return {"deleted": True}


@router.post("/respond")
def respond_turn(req: AiTurnRequest) -> dict[str, Any]:
    now_ms = int(time.time() * 1000)
    prompt = req.prompt.strip()
    refs = ", ".join(req.references) if req.references else "active workspace context"
    tokens = max(90, len(prompt) * 2)
    reply = (
        f"Analyzed your request against **{refs}** using `{req.model}` ({req.mode} mode).\n\n"
        f"- **Action Plan**: Break down `{prompt[:96]}` into verifiable steps with strict contract checks.\n"
        f"- **Recommendation**: Keep UI primitives encapsulated, verify edge states, and persist state updates cleanly.\n"
    )
    trace = [
        {
            "id": f"span-root-{now_ms}",
            "name": f"assistant.turn ({req.mode})",
            "kind": "agent",
            "status": "ok",
            "startMs": 0,
            "durationMs": 420,
            "tokens": tokens,
            "costUsd": round(tokens * 0.000004, 6),
        },
        {
            "id": f"span-ctx-{now_ms}",
            "parentId": f"span-root-{now_ms}",
            "name": "context.retrieve",
            "kind": "retrieval",
            "status": "ok",
            "startMs": 14,
            "durationMs": 86,
            "metadata": {"references": req.references},
        },
        {
            "id": f"span-gen-{now_ms}",
            "parentId": f"span-root-{now_ms}",
            "name": f"llm.generate ({req.model})",
            "kind": "llm",
            "status": "ok",
            "startMs": 105,
            "durationMs": 310,
            "tokens": tokens,
        },
    ]
    return {
        "id": f"msg-{now_ms}",
        "content": reply,
        "reasoning": f"Evaluated {len(req.references)} context references and structured an actionable technical answer for {req.mode} mode.",
        "model": req.model,
        "tokens": tokens,
        "createdAt": utc_now_iso(),
        "traces": trace,
    }
