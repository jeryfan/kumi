from __future__ import annotations

import re
from posixpath import dirname
from typing import Any

from fastapi import APIRouter, HTTPException, status

from ..auth import AuthenticatedUser, CurrentUser, OptionalUser
from ..db import FirestoreRepo, is_app_bootstrapped, mark_app_bootstrapped, utc_now_iso
from ..schemas.workspace import CodeFilePayload, CodeRunRequest, CodeSearchRequest
from ..services import run_code_workspace_file
from ..services.seed_data import starter_code_files

router = APIRouter(prefix="/api/code", tags=["code"])
_repo = FirestoreRepo("code_files")


def _derive_folder(path: str, explicit_folder: str | None) -> str:
    if explicit_folder is not None:
        return explicit_folder.strip("/")
    parent = dirname(path.strip("/"))
    return "" if parent in ("", ".") else parent


@router.get("/files")
def list_code_files(user: AuthenticatedUser = CurrentUser) -> list[dict[str, Any]]:
    files = _repo.list_by_owner(user.uid, limit=150)
    files.sort(key=lambda f: str(f.get("path") or f.get("name") or ""))
    return files


@router.post("/bootstrap")
def bootstrap_code_files(user: AuthenticatedUser = CurrentUser) -> dict[str, Any]:
    existing = _repo.list_by_owner(user.uid, limit=150)
    if existing or is_app_bootstrapped(user.uid, "code"):
        if not is_app_bootstrapped(user.uid, "code"):
            mark_app_bootstrapped(user.uid, "code")
        existing.sort(key=lambda f: str(f.get("path") or f.get("name") or ""))
        return {"bootstrapped": False, "files": existing}

    now = utc_now_iso()
    created: list[dict[str, Any]] = []
    for item in starter_code_files(now):
        fid = str(item["id"])
        created.append(_repo.upsert_owned(fid, user.uid, item))
    mark_app_bootstrapped(user.uid, "code")
    created.sort(key=lambda f: str(f.get("path") or f.get("name") or ""))
    return {"bootstrapped": True, "files": created}


@router.put("/files/{file_id}")
def save_code_file(
    file_id: str,
    payload: CodeFilePayload,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    data = payload.model_dump(exclude_none=True)
    data["folder"] = _derive_folder(payload.path, payload.folder)
    data["updatedAt"] = utc_now_iso()
    return _repo.upsert_owned(file_id, user.uid, data)


@router.delete("/files/{file_id}")
def delete_code_file(file_id: str, user: AuthenticatedUser = CurrentUser) -> dict[str, bool]:
    _repo.delete_owned(file_id, user.uid)
    return {"deleted": True}


@router.post("/search")
def search_code(
    req: CodeSearchRequest,
    user: AuthenticatedUser | None = OptionalUser,
) -> list[dict[str, Any]]:
    raw_query = req.query
    if req.regex:
        flags = 0 if req.caseSensitive else re.IGNORECASE
        try:
            pattern = re.compile(raw_query, flags)
        except re.error as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid regular expression: {exc}",
            ) from exc
    else:
        flags = 0 if req.caseSensitive else re.IGNORECASE
        pattern = re.compile(re.escape(raw_query), flags)

    files_by_id: dict[str, dict[str, Any]] = {}
    if user:
        for doc in _repo.list_by_owner(user.uid, limit=150):
            files_by_id[str(doc["id"])] = doc
    if req.files:
        for idx, item in enumerate(req.files):
            if isinstance(item, dict):
                fid = str(item.get("id") or item.get("path") or f"draft-{idx}")
                files_by_id[fid] = {**item, "id": fid}
    elif not files_by_id:
        for item in starter_code_files(utc_now_iso()):
            files_by_id[str(item["id"])] = item

    hits: list[dict[str, Any]] = []
    ordered_files = sorted(files_by_id.values(), key=lambda f: str(f.get("path") or f.get("name") or ""))
    for f in ordered_files:
        content = str(f.get("content") or "")
        path = str(f.get("path") or f.get("name") or "")
        for line_no, line in enumerate(content.splitlines(), start=1):
            for match in pattern.finditer(line):
                hits.append(
                    {
                        "fileId": str(f["id"]),
                        "path": path,
                        "line": line_no,
                        "col": match.start() + 1,
                        "matchLength": max(1, match.end() - match.start()),
                        "preview": line.strip()[:180],
                    }
                )
                if len(hits) >= 200:
                    return hits
    return hits


@router.post("/run")
async def run_workspace_code(
    req: CodeRunRequest,
    user: AuthenticatedUser | None = OptionalUser,
) -> dict[str, Any]:
    content = req.content
    file_path = req.filePath
    language = req.language

    if content is None and file_path:
        candidates: list[dict[str, Any]] = []
        if req.files:
            candidates.extend(f for f in req.files if isinstance(f, dict))
        if user:
            try:
                candidates.extend(_repo.list_by_owner(user.uid, limit=150))
            except Exception:
                pass
        if not candidates:
            candidates = starter_code_files(utc_now_iso())
        for item in candidates:
            if str(item.get("path") or "") == file_path or str(item.get("name") or "") == file_path:
                content = str(item.get("content") or "")
                language = language or str(item.get("language") or "")
                break

    if content is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Code content or an existing filePath is required to run.",
        )

    return await run_code_workspace_file(
        language=language,
        command=req.command,
        file_path=file_path,
        content=content,
    )
