from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class WorkTaskPayload(BaseModel):
    id: str = Field(min_length=1, max_length=96)
    identifier: str = Field(min_length=2, max_length=32, pattern=r"^[A-Z]+-[0-9]+$")
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=4000)
    status: str = Field(default="todo", max_length=32)
    priority: str = Field(default="medium", max_length=16)
    assignee: str = Field(default="Unassigned", max_length=80)
    sprint: str = Field(default="Sprint 14", max_length=64)
    estimate: float = Field(default=2, ge=0, le=100)
    tags: list[str] = Field(default_factory=list)


class CodeFilePayload(BaseModel):
    id: str = Field(min_length=1, max_length=96)
    path: str = Field(min_length=1, max_length=240)
    name: str = Field(min_length=1, max_length=120)
    language: str = Field(default="ts", max_length=32)
    content: str = Field(default="", max_length=200000)


class CodeSearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=200)


class CodeRunRequest(BaseModel):
    command: str = Field(default="typecheck", max_length=64)
    filePath: str | None = Field(default=None, max_length=240)


class AiSessionPayload(BaseModel):
    id: str = Field(min_length=1, max_length=96)
    title: str = Field(min_length=1, max_length=160)
    model: str = Field(default="claude-sonnet-4", max_length=80)
    messages: list[dict[str, Any]] = Field(default_factory=list)
    traces: list[dict[str, Any]] = Field(default_factory=list)


class AiTurnRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=8000)
    model: str = Field(default="claude-sonnet-4", max_length=80)
    mode: str = Field(default="architect", max_length=32)
    references: list[str] = Field(default_factory=list)


class ChatMessagePayload(BaseModel):
    id: str = Field(min_length=1, max_length=96)
    channelId: str = Field(min_length=1, max_length=64)
    authorName: str = Field(min_length=1, max_length=80)
    authorInitials: str = Field(min_length=1, max_length=4)
    body: str = Field(min_length=1, max_length=4000)
    attachmentId: str | None = Field(default=None, max_length=120)
    replies: list[dict[str, Any]] = Field(default_factory=list)
    reactions: list[dict[str, Any]] = Field(default_factory=list)


class ChatReplyRequest(BaseModel):
    authorName: str = Field(min_length=1, max_length=80)
    authorInitials: str = Field(min_length=1, max_length=4)
    body: str = Field(min_length=1, max_length=2000)


class WikiPagePayload(BaseModel):
    id: str = Field(min_length=1, max_length=96)
    title: str = Field(min_length=1, max_length=160)
    category: str = Field(default="Architecture", max_length=64)
    content: str = Field(default="", max_length=200000)
    starred: bool = False
    updatedBy: str = Field(default="You", max_length=80)
