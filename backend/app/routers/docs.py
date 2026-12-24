from __future__ import annotations

import re
import time
from typing import Any

from fastapi import APIRouter, HTTPException, status

from ..auth import AuthenticatedUser, CurrentUser, OptionalUser
from ..db import FirestoreRepo, is_app_bootstrapped, mark_app_bootstrapped, utc_now_iso
from ..schemas.workspace import WikiPagePayload, WikiSearchRequest, WikiSnapshotRequest
from ..services.seed_data import starter_wiki_pages

router = APIRouter(prefix="/api/docs", tags=["docs"])
_repo = FirestoreRepo("wiki_pages")
_MAX_REVISIONS = 20


def _sort_pages(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    items.sort(key=lambda p: (float(p.get("order") or 0), str(p.get("title") or "").lower()))
    return items


def _actor_name(user: AuthenticatedUser, explicit: str | None = None) -> str:
    if explicit and explicit.strip():
        return explicit.strip()[:80]
    if user.name and user.name.strip():
        return user.name.strip()[:80]
    if user.email:
        return user.email.split("@")[0][:80]
    return "You"


@router.get("/pages")
def list_pages(user: AuthenticatedUser = CurrentUser) -> list[dict[str, Any]]:
    return _sort_pages(_repo.list_by_owner(user.uid, limit=150))


@router.post("/bootstrap")
def bootstrap_pages(user: AuthenticatedUser = CurrentUser) -> dict[str, Any]:
    existing = _repo.list_by_owner(user.uid, limit=150)
    if existing or is_app_bootstrapped(user.uid, "docs"):
        if not is_app_bootstrapped(user.uid, "docs"):
            mark_app_bootstrapped(user.uid, "docs")
        return {"bootstrapped": False, "pages": _sort_pages(existing)}

    now = utc_now_iso()
    created = [_repo.upsert_owned(str(page["id"]), user.uid, page) for page in starter_wiki_pages(now)]
    mark_app_bootstrapped(user.uid, "docs")
    return {"bootstrapped": True, "pages": _sort_pages(created)}


@router.put("/pages/{page_id}")
def save_page(
    page_id: str,
    payload: WikiPagePayload,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    existing = _repo.get_owned_or_none(page_id, user.uid)
    data = payload.model_dump(exclude_none=True)
    if payload.revisions is None and existing and isinstance(existing.get("revisions"), list):
        data["revisions"] = existing["revisions"][:_MAX_REVISIONS]
    elif payload.revisions is not None:
        data["revisions"] = [r.model_dump(exclude_none=True) for r in payload.revisions[:_MAX_REVISIONS]]
    data["updatedAt"] = utc_now_iso()
    return _repo.upsert_owned(page_id, user.uid, data)


@router.post("/pages/{page_id}/snapshots")
def create_snapshot(
    page_id: str,
    req: WikiSnapshotRequest,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    page = _repo.get_owned(page_id, user.uid)
    now = utc_now_iso()
    snapshot_content = req.content if req.content is not None else str(page.get("content") or "")
    snapshot = {
        "id": f"rev-{int(time.time() * 1000)}",
        "summary": req.summary.strip() or "Manual snapshot",
        "content": snapshot_content,
        "savedBy": _actor_name(user, req.savedBy),
        "savedAt": now,
    }
    revisions = list(page.get("revisions") or [])
    revisions.insert(0, snapshot)
    page["revisions"] = revisions[:_MAX_REVISIONS]
    if req.content is not None:
        page["content"] = snapshot_content
    page["updatedBy"] = snapshot["savedBy"]
    page["updatedAt"] = now
    saved = _repo.upsert_owned(page_id, user.uid, page)
    return {"snapshot": snapshot, "page": saved}


@router.post("/pages/{page_id}/restore/{revision_id}")
def restore_snapshot(
    page_id: str,
    revision_id: str,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    page = _repo.get_owned(page_id, user.uid)
    revisions = list(page.get("revisions") or [])
    target = next((r for r in revisions if isinstance(r, dict) and str(r.get("id")) == revision_id), None)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Revision snapshot not found.")

    now = utc_now_iso()
    actor = _actor_name(user)
    backup = {
        "id": f"rev-{int(time.time() * 1000)}",
        "summary": f"Auto-saved before restoring '{str(target.get('summary') or revision_id)[:80]}'",
        "content": str(page.get("content") or ""),
        "savedBy": actor,
        "savedAt": now,
    }
    revisions.insert(0, backup)
    page["content"] = str(target.get("content") or "")
    page["revisions"] = revisions[:_MAX_REVISIONS]
    page["updatedBy"] = actor
    page["updatedAt"] = now
    return _repo.upsert_owned(page_id, user.uid, page)


@router.post("/search")
def search_pages(
    req: WikiSearchRequest,
    user: AuthenticatedUser | None = OptionalUser,
) -> list[dict[str, Any]]:
    pages_by_id: dict[str, dict[str, Any]] = {}
    if user:
        for p in _repo.list_by_owner(user.uid, limit=150):
            pages_by_id[str(p["id"])] = p
    if req.pages:
        for idx, p in enumerate(req.pages):
            if isinstance(p, dict):
                pid = str(p.get("id") or f"draft-{idx}")
                pages_by_id[pid] = {**p, "id": pid}
    elif not pages_by_id:
        for p in starter_wiki_pages(utc_now_iso()):
            pages_by_id[str(p["id"])] = p

    needle = req.query.strip().lower()
    tokens = [t for t in re.findall(r"[a-z0-9_]+", needle) if len(t) > 1] or [needle]
    results: list[dict[str, Any]] = []

    for page in pages_by_id.values():
        if req.category and str(page.get("category") or "").lower() != req.category.strip().lower():
            continue
        tags = [str(t) for t in (page.get("tags") or [])]
        if req.tag and req.tag.strip().lower() not in [t.lower() for t in tags]:
            continue
        if req.starredOnly and not bool(page.get("starred", False)):
            continue

        title = str(page.get("title") or "Untitled")
        content = str(page.get("content") or "")
        category = str(page.get("category") or "General")
        haystack = f"{title}\n{' '.join(tags)}\n{category}\n{content}".lower()

        exact_count = haystack.count(needle) if needle else 0
        token_hits = sum(1 for tok in tokens if tok in haystack)
        if exact_count == 0 and token_hits == 0:
            continue

        snippet = ""
        for line in content.splitlines():
            if needle in line.lower() or any(tok in line.lower() for tok in tokens):
                snippet = line.strip()[:200]
                break
        if not snippet:
            snippet = content.strip()[:200]

        title_boost = 0.35 if needle in title.lower() else 0.0
        tag_boost = 0.2 if any(needle in t.lower() for t in tags) else 0.0
        score = round(min(1.0, (token_hits / len(tokens)) * 0.55 + min(0.25, exact_count * 0.08) + title_boost + tag_boost), 3)
        results.append(
            {
                "pageId": str(page["id"]),
                "title": title,
                "category": category,
                "icon": page.get("icon"),
                "tags": tags,
                "starred": bool(page.get("starred", False)),
                "snippet": snippet,
                "matchCount": max(exact_count, token_hits),
                "score": score,
            }
        )

    results.sort(key=lambda r: (r["score"], r["matchCount"]), reverse=True)
    return results[:50]


@router.delete("/pages/{page_id}")
def delete_page(page_id: str, user: AuthenticatedUser = CurrentUser) -> dict[str, bool]:
    existing = _repo.get_owned_or_none(page_id, user.uid)
    parent_fallback = existing.get("parentId") if existing else None
    all_pages = _repo.list_by_owner(user.uid, limit=150)
    now = utc_now_iso()
    for child in all_pages:
        if str(child.get("parentId") or "") == page_id:
            if parent_fallback:
                child["parentId"] = parent_fallback
            else:
                child.pop("parentId", None)
            child["updatedAt"] = now
            _repo.upsert_owned(str(child["id"]), user.uid, child)
    _repo.delete_owned(page_id, user.uid)
    return {"deleted": True}
