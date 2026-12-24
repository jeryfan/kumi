from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import firebase_admin
from fastapi import Depends, Header, HTTPException, status
from firebase_admin import auth as fb_auth

from .config import get_settings


@dataclass(frozen=True)
class AuthenticatedUser:
    uid: str
    email: str | None
    name: str | None


def ensure_firebase_app() -> firebase_admin.App:
    try:
        return firebase_admin.get_app()
    except ValueError:
        settings = get_settings()
        options: dict[str, Any] = {}
        if settings.project_id:
            options["projectId"] = settings.project_id
        return firebase_admin.initialize_app(options=options or None)


def _extract_bearer(authorization: str | None) -> str | None:
    if not authorization:
        return None
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        return None
    return token.strip()


def verify_firebase_token(token: str) -> AuthenticatedUser:
    ensure_firebase_app()
    try:
        decoded = fb_auth.verify_id_token(token)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
        ) from exc
    uid = str(decoded.get("uid", "")).strip()
    if not uid:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing token subject.")
    return AuthenticatedUser(
        uid=uid,
        email=decoded.get("email"),
        name=decoded.get("name"),
    )


def require_user(authorization: str | None = Header(default=None)) -> AuthenticatedUser:
    token = _extract_bearer(authorization)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sign in with Google to save changes.",
        )
    return verify_firebase_token(token)


def optional_user(authorization: str | None = Header(default=None)) -> AuthenticatedUser | None:
    token = _extract_bearer(authorization)
    if not token:
        return None
    return verify_firebase_token(token)


CurrentUser = Depends(require_user)
OptionalUser = Depends(optional_user)
