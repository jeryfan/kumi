from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class WorkSubtask(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    title: str = Field(min_length=1, max_length=240)
    done: bool = False


class WorkComment(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    authorName: str = Field(min_length=1, max_length=80)
    authorInitials: str = Field(default="YO", max_length=4)
    body: str = Field(min_length=1, max_length=2000)
    createdAt: str = Field(min_length=1, max_length=64)


class WorkTaskPayload(BaseModel):
    id: str = Field(min_length=1, max_length=96)
    identifier: str = Field(min_length=2, max_length=32, pattern=r"^[A-Z]+-[0-9]+$")
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=4000)
    issueType: Literal["feature", "bug", "chore"] = "feature"
    status: Literal["backlog", "todo", "in-progress", "review", "done"] = "todo"
    priority: Literal["urgent", "high", "medium", "low"] = "medium"
    assignee: str = Field(default="Unassigned", max_length=80)
    sprint: str = Field(default="Cycle 18", max_length=64)
    estimate: float = Field(default=2, ge=0, le=100)
    dueDate: str | None = Field(default=None, max_length=32)
    order: float = Field(default=0)
    tags: list[str] = Field(default_factory=list, max_length=20)
    subtasks: list[WorkSubtask] = Field(default_factory=list, max_length=50)
    comments: list[WorkComment] = Field(default_factory=list, max_length=100)


class WorkTaskMoveRequest(BaseModel):
    status: Literal["backlog", "todo", "in-progress", "review", "done"]
    order: float
    sprint: str | None = Field(default=None, max_length=64)


class WorkTaskCommentRequest(BaseModel):
    body: str = Field(min_length=1, max_length=2000)
    authorName: str | None = Field(default=None, max_length=80)
    authorInitials: str | None = Field(default=None, max_length=4)


class CodeFilePayload(BaseModel):
    id: str = Field(min_length=1, max_length=96)
    path: str = Field(min_length=1, max_length=240)
    name: str = Field(min_length=1, max_length=120)
    folder: str | None = Field(default=None, max_length=200)
    language: str = Field(default="ts", max_length=32)
    content: str = Field(default="", max_length=200000)
    isEntry: bool = False


class CodeSearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=200)
    regex: bool = False
    caseSensitive: bool = False
    files: list[dict[str, Any]] | None = Field(default=None, max_length=150)


class CodeRunRequest(BaseModel):
    language: str | None = Field(default=None, max_length=32)
    command: str = Field(default="run", max_length=64)
    filePath: str | None = Field(default=None, max_length=240)
    content: str | None = Field(default=None, max_length=200000)
    files: list[dict[str, Any]] | None = Field(default=None, max_length=150)


class AiArtifact(BaseModel):
    id: str = Field(min_length=1, max_length=96)
    title: str = Field(min_length=1, max_length=160)
    kind: Literal["markdown", "mermaid", "html", "csv", "code", "json"] = "markdown"
    language: str = Field(default="markdown", max_length=32)
    content: str = Field(default="", max_length=200000)
    updatedAt: str | None = Field(default=None, max_length=64)


class AiSessionPayload(BaseModel):
    id: str = Field(min_length=1, max_length=96)
    title: str = Field(min_length=1, max_length=160)
    assistantId: str = Field(default="general", max_length=96)
    model: str = Field(default="claude-sonnet-4", max_length=80)
    pinned: bool = False
    messages: list[dict[str, Any]] = Field(default_factory=list, max_length=500)
    artifacts: list[dict[str, Any]] = Field(default_factory=list, max_length=100)
    traces: list[dict[str, Any]] = Field(default_factory=list, max_length=500)


class AiAssistantPayload(BaseModel):
    id: str = Field(min_length=1, max_length=96)
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=300)
    icon: str | None = Field(default=None, max_length=32)
    systemPrompt: str = Field(min_length=1, max_length=8000)
    defaultModel: str = Field(default="claude-sonnet-4", max_length=80)
    enabledTools: list[str] = Field(default_factory=list, max_length=20)


class AiTurnRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=8000)
    model: str = Field(default="claude-sonnet-4", max_length=80)
    mode: str = Field(default="general", max_length=32)
    assistantId: str | None = Field(default=None, max_length=96)
    systemPrompt: str | None = Field(default=None, max_length=8000)
    enabledTools: list[str] | None = Field(default=None, max_length=20)
    references: list[str] = Field(default_factory=list, max_length=30)
    history: list[dict[str, Any]] = Field(default_factory=list, max_length=40)
    workspaceContext: dict[str, Any] | None = None


class AiToolApproveRequest(BaseModel):
    toolCallId: str = Field(min_length=1, max_length=96)
    toolName: Literal["create_task", "save_wiki_page", "write_code_file"]
    approved: bool = True
    input: dict[str, Any] = Field(default_factory=dict)
    parentSpanId: str | None = Field(default=None, max_length=96)


class ChatPinnedNote(BaseModel):
    title: str = Field(default="Channel Notes", max_length=120)
    lines: list[str] = Field(default_factory=list, max_length=100)


class ChatChannelPayload(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=80)
    kind: Literal["channel", "dm"] = "channel"
    description: str = Field(default="", max_length=300)
    topic: str = Field(default="", max_length=240)
    members: list[str] = Field(default_factory=list, max_length=100)
    pinnedNote: ChatPinnedNote | None = None


class ChatAttachment(BaseModel):
    id: str = Field(min_length=1, max_length=120)
    name: str = Field(min_length=1, max_length=160)
    kind: str = Field(default="file", max_length=32)
    mimeType: str | None = Field(default=None, max_length=120)
    previewText: str | None = Field(default=None, max_length=8000)
    targetApp: str | None = Field(default=None, max_length=32)
    targetId: str | None = Field(default=None, max_length=120)


class ChatMessagePayload(BaseModel):
    id: str = Field(min_length=1, max_length=96)
    channelId: str = Field(min_length=1, max_length=64)
    authorId: str | None = Field(default=None, max_length=128)
    authorName: str = Field(min_length=1, max_length=80)
    authorInitials: str = Field(min_length=1, max_length=4)
    body: str = Field(min_length=1, max_length=4000)
    attachmentId: str | None = Field(default=None, max_length=120)
    attachment: ChatAttachment | None = None
    pinned: bool = False
    editedAt: str | None = Field(default=None, max_length=64)
    replies: list[dict[str, Any]] = Field(default_factory=list, max_length=200)
    reactions: list[dict[str, Any]] = Field(default_factory=list, max_length=50)


class ChatReplyRequest(BaseModel):
    authorName: str = Field(min_length=1, max_length=80)
    authorInitials: str = Field(min_length=1, max_length=4)
    body: str = Field(min_length=1, max_length=2000)


class ChatReactionRequest(BaseModel):
    emoji: str = Field(min_length=1, max_length=16)
    userId: str | None = Field(default=None, max_length=128)
    userName: str | None = Field(default=None, max_length=80)


class WikiRevision(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    summary: str = Field(min_length=1, max_length=200)
    content: str = Field(default="", max_length=200000)
    savedBy: str = Field(default="You", max_length=80)
    savedAt: str = Field(min_length=1, max_length=64)


class WikiPagePayload(BaseModel):
    id: str = Field(min_length=1, max_length=96)
    parentId: str | None = Field(default=None, max_length=96)
    order: float = Field(default=0)
    title: str = Field(min_length=1, max_length=160)
    icon: str | None = Field(default=None, max_length=32)
    category: str = Field(default="Engineering", max_length=64)
    tags: list[str] = Field(default_factory=list, max_length=20)
    content: str = Field(default="", max_length=200000)
    starred: bool = False
    revisions: list[WikiRevision] | None = Field(default=None, max_length=20)
    updatedBy: str = Field(default="You", max_length=80)


class WikiSnapshotRequest(BaseModel):
    summary: str = Field(default="Manual snapshot", max_length=200)
    content: str | None = Field(default=None, max_length=200000)
    savedBy: str | None = Field(default=None, max_length=80)


class WikiSearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=200)
    category: str | None = Field(default=None, max_length=64)
    tag: str | None = Field(default=None, max_length=64)
    starredOnly: bool = False
    pages: list[dict[str, Any]] | None = Field(default=None, max_length=150)


class WorkspaceMetaPayload(BaseModel):
    bootstrapped: dict[str, bool] = Field(default_factory=dict)
