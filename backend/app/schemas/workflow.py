from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class WorkflowPayload(BaseModel):
    id: str = Field(min_length=1, max_length=96)
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    nodes: list[dict[str, Any]] = Field(default_factory=list)
    edges: list[dict[str, Any]] = Field(default_factory=list)
    envVars: list[dict[str, Any]] = Field(default_factory=list)
    convVars: list[dict[str, Any]] = Field(default_factory=list)
    versions: list[dict[str, Any]] = Field(default_factory=list)
    runs: list[dict[str, Any]] = Field(default_factory=list)


class WorkflowExecuteRequest(BaseModel):
    nodes: list[dict[str, Any]] = Field(default_factory=list)
    edges: list[dict[str, Any]] = Field(default_factory=list)
    inputs: dict[str, Any] = Field(default_factory=dict)
    envVars: list[dict[str, Any]] = Field(default_factory=list)
    convVars: list[dict[str, Any]] = Field(default_factory=list)
    targetNodeId: str | None = None
    allowExternalHttp: bool = True


class WorkflowRunStepResult(BaseModel):
    id: str
    nodeId: str
    title: str
    nodeType: str
    status: str
    durationMs: int
    tokens: int | None = None
    inputs: dict[str, Any] = Field(default_factory=dict)
    outputs: dict[str, Any] = Field(default_factory=dict)
    error: str | None = None
    startedAt: str


class WorkflowExecuteResponse(BaseModel):
    id: str
    mode: str
    status: str
    startedAt: str
    durationMs: int
    totalTokens: int
    inputs: dict[str, Any]
    outputs: dict[str, Any]
    runtimeValues: dict[str, Any]
    steps: list[WorkflowRunStepResult]
    error: str | None = None
