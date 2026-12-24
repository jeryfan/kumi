from __future__ import annotations

from typing import Any

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from ..auth import AuthenticatedUser, CurrentUser
from ..db import FirestoreRepo, utc_now_iso
from ..schemas.workflow import WorkflowExecuteRequest, WorkflowExecuteResponse, WorkflowPayload
from ..services import collab_hub, execute_workflow_graph

router = APIRouter(prefix="/api/workflows", tags=["workflows"])
ws_router = APIRouter(tags=["workflows-ws"])
_repo = FirestoreRepo("workflows")


@router.get("")
def list_workflows(user: AuthenticatedUser = CurrentUser) -> list[dict[str, Any]]:
    return _repo.list_by_owner(user.uid)


@router.put("/{workflow_id}")
def save_workflow(
    workflow_id: str,
    payload: WorkflowPayload,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    data = payload.model_dump()
    data["updatedAt"] = utc_now_iso()
    return _repo.upsert_owned(workflow_id, user.uid, data)


@router.delete("/{workflow_id}")
def delete_workflow(workflow_id: str, user: AuthenticatedUser = CurrentUser) -> dict[str, bool]:
    _repo.delete_owned(workflow_id, user.uid)
    return {"deleted": True}


@router.post("/run-draft", response_model=WorkflowExecuteResponse)
async def run_draft_workflow(req: WorkflowExecuteRequest) -> WorkflowExecuteResponse:
    return await execute_workflow_graph(req)


@router.post("/{workflow_id}/execute", response_model=WorkflowExecuteResponse)
async def execute_saved_workflow(
    workflow_id: str,
    req: WorkflowExecuteRequest,
    user: AuthenticatedUser = CurrentUser,
) -> WorkflowExecuteResponse:
    doc = _repo.get_owned(workflow_id, user.uid)
    result = await execute_workflow_graph(req)
    runs = list(doc.get("runs") or [])
    runs.insert(0, result.model_dump())
    doc["runs"] = runs[:15]
    doc["updatedAt"] = utc_now_iso()
    _repo.upsert_owned(workflow_id, user.uid, doc)
    return result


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
