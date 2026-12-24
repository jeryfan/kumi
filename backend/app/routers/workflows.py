from __future__ import annotations

import json
import time
from collections.abc import AsyncIterator
from typing import Any

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect
from fastapi.responses import StreamingResponse

from ..auth import AuthenticatedUser, CurrentUser, OptionalUser
from ..db import FirestoreRepo, utc_now_iso
from ..schemas.workflow import (
    WorkflowExecuteRequest,
    WorkflowExecuteResponse,
    WorkflowPayload,
    WorkflowPublishRequest,
)
from ..services import collab_hub, execute_workflow_graph, stream_workflow_graph

router = APIRouter(prefix="/api/workflows", tags=["workflows"])
ws_router = APIRouter(tags=["workflows-ws"])
_repo = FirestoreRepo("workflows")
_runs_repo = FirestoreRepo("workflow_runs")


def _persist_run_record(
    owner_id: str,
    workflow_id: str,
    run_data: dict[str, Any],
    workflow_doc: dict[str, Any] | None = None,
) -> None:
    now = utc_now_iso()
    run_id = str(run_data.get("id") or f"run-{int(time.time() * 1000)}")
    persisted = {
        **run_data,
        "workflowId": workflow_id,
        "workflowName": run_data.get("workflowName") or (workflow_doc.get("name") if workflow_doc else workflow_id),
        "updatedAt": now,
    }
    _runs_repo.upsert_owned(run_id, owner_id, persisted)

    doc = workflow_doc or _repo.get_owned_or_none(workflow_id, owner_id)
    if doc is not None:
        runs = list(doc.get("runs") or [])
        runs.insert(0, persisted)
        doc["runs"] = runs[:15]
        doc["updatedAt"] = now
        _repo.upsert_owned(workflow_id, owner_id, doc)


@router.get("")
def list_workflows(user: AuthenticatedUser = CurrentUser) -> list[dict[str, Any]]:
    return _repo.list_by_owner(user.uid)


@router.get("/{workflow_id}")
def get_workflow(workflow_id: str, user: AuthenticatedUser = CurrentUser) -> dict[str, Any]:
    return _repo.get_owned(workflow_id, user.uid)


@router.put("/{workflow_id}")
def save_workflow(
    workflow_id: str,
    payload: WorkflowPayload,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    data = payload.model_dump(exclude_none=True)
    data["updatedAt"] = utc_now_iso()
    return _repo.upsert_owned(workflow_id, user.uid, data)


@router.delete("/{workflow_id}")
def delete_workflow(workflow_id: str, user: AuthenticatedUser = CurrentUser) -> dict[str, bool]:
    _repo.delete_owned(workflow_id, user.uid)
    return {"deleted": True}


@router.post("/run-draft", response_model=WorkflowExecuteResponse)
async def run_draft_workflow(
    req: WorkflowExecuteRequest,
    user: AuthenticatedUser | None = OptionalUser,
) -> WorkflowExecuteResponse:
    result = await execute_workflow_graph(req, owner_id=user.uid if user else None)
    persisted = False
    if user and req.workflowId:
        try:
            _persist_run_record(
                user.uid,
                req.workflowId,
                {**result.model_dump(), "persisted": True, "origin": "cloud"},
            )
            persisted = True
        except Exception:
            # Why: Transient Firestore persistence failure must not drop the completed run result; report persisted=False instead.
            persisted = False
    return result.model_copy(
        update={
            "persisted": persisted,
            "origin": "cloud" if persisted else "server",
        }
    )


@router.post("/run-stream")
async def stream_draft_workflow(
    req: WorkflowExecuteRequest,
    user: AuthenticatedUser | None = OptionalUser,
) -> StreamingResponse:
    owner_id = user.uid if user else None

    async def _event_stream() -> AsyncIterator[str]:
        async for event_name, payload in stream_workflow_graph(req, owner_id=owner_id):
            if event_name == "run_end":
                persisted = False
                if owner_id and req.workflowId:
                    try:
                        _persist_run_record(
                            owner_id,
                            req.workflowId,
                            {**payload, "persisted": True, "origin": "cloud"},
                        )
                        persisted = True
                    except Exception:
                        # Why: Persistence failure must not abort SSE run_end delivery; report persisted=False and origin="server" accurately.
                        persisted = False
                payload = {
                    **payload,
                    "persisted": persisted,
                    "origin": "cloud" if persisted else "server",
                }
            encoded = json.dumps(payload, ensure_ascii=False)
            yield f"event: {event_name}\ndata: {encoded}\n\n"

    return StreamingResponse(
        _event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/{workflow_id}/execute", response_model=WorkflowExecuteResponse)
async def execute_saved_workflow(
    workflow_id: str,
    req: WorkflowExecuteRequest,
    user: AuthenticatedUser = CurrentUser,
) -> WorkflowExecuteResponse:
    doc = _repo.get_owned(workflow_id, user.uid)
    effective_req = req.model_copy(
        update={
            "workflowId": workflow_id,
            "workflowName": req.workflowName or str(doc.get("name") or workflow_id),
            "nodes": req.nodes if req.nodes else list(doc.get("nodes") or []),
            "edges": req.edges if req.edges else list(doc.get("edges") or []),
            "envVars": req.envVars if req.envVars else list(doc.get("envVars") or []),
            "convVars": req.convVars if req.convVars else list(doc.get("convVars") or []),
        }
    )
    result = await execute_workflow_graph(effective_req, owner_id=user.uid)
    _persist_run_record(
        user.uid,
        workflow_id,
        {**result.model_dump(), "persisted": True, "origin": "cloud"},
        doc,
    )
    return result.model_copy(update={"persisted": True, "origin": "cloud"})


@router.get("/{workflow_id}/runs")
def list_workflow_runs(
    workflow_id: str,
    status_filter: str | None = Query(default=None, alias="status"),
    limit: int = Query(default=50, ge=1, le=200),
    user: AuthenticatedUser = CurrentUser,
) -> list[dict[str, Any]]:
    all_runs = _runs_repo.list_by_owner(user.uid, limit=200)
    filtered = [
        run
        for run in all_runs
        if str(run.get("workflowId") or "") == workflow_id
        and (not status_filter or str(run.get("status") or "") == status_filter)
    ]
    filtered.sort(key=lambda r: str(r.get("startedAt") or r.get("updatedAt") or ""), reverse=True)
    return filtered[:limit]


@router.post("/{workflow_id}/publish")
def publish_workflow_version(
    workflow_id: str,
    req: WorkflowPublishRequest,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    doc = _repo.get_owned(workflow_id, user.uid)
    now = utc_now_iso()
    versions = list(doc.get("versions") or [])
    next_num = len(versions) + 1
    nodes = req.nodes if req.nodes is not None else list(doc.get("nodes") or [])
    edges = req.edges if req.edges is not None else list(doc.get("edges") or [])
    env_vars = req.envVars if req.envVars is not None else list(doc.get("envVars") or [])
    conv_vars = req.convVars if req.convVars is not None else list(doc.get("convVars") or [])

    snapshot = {
        "id": f"ver-{int(time.time() * 1000)}",
        "label": req.label.strip() or f"v{next_num}.0",
        "notes": req.notes.strip(),
        "createdAt": now,
        "graph": {
            "version": 1,
            "nodes": nodes,
            "edges": edges,
            "viewport": req.viewport or {"x": 0, "y": 0, "zoom": 1},
        },
        "envVars": env_vars,
        "convVars": conv_vars,
    }
    versions.insert(0, snapshot)
    doc["nodes"] = nodes
    doc["edges"] = edges
    doc["envVars"] = env_vars
    doc["convVars"] = conv_vars
    doc["versions"] = versions[:50]
    doc["updatedAt"] = now
    saved = _repo.upsert_owned(workflow_id, user.uid, doc)
    return {"version": snapshot, "workflow": saved}


@ws_router.websocket("/api/ws/workflows/{room_id}")
async def workflow_collab_socket(websocket: WebSocket, room_id: str) -> None:
    clean_room = room_id[:80]
    await collab_hub.join(clean_room, websocket)
    try:
        while True:
            message = await websocket.receive_json()
            if isinstance(message, dict):
                await collab_hub.broadcast(clean_room, websocket, message)
    except WebSocketDisconnect:
        await collab_hub.leave(clean_room, websocket)
    except Exception:
        await collab_hub.leave(clean_room, websocket)
