from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class WorkflowPayload(BaseModel):
    id: str = Field(min_length=1, max_length=96)
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    nodes: list[dict[str, Any]] = Field(default_factory=list, max_length=200)
    edges: list[dict[str, Any]] = Field(default_factory=list, max_length=400)
    envVars: list[dict[str, Any]] = Field(default_factory=list, max_length=100)
    convVars: list[dict[str, Any]] = Field(default_factory=list, max_length=100)
    versions: list[dict[str, Any]] = Field(default_factory=list, max_length=50)
    runs: list[dict[str, Any]] = Field(default_factory=list, max_length=50)


class WorkflowPublishRequest(BaseModel):
    label: str = Field(default="", max_length=80)
    notes: str = Field(default="", max_length=500)
    nodes: list[dict[str, Any]] | None = Field(default=None, max_length=200)
    edges: list[dict[str, Any]] | None = Field(default=None, max_length=400)
    envVars: list[dict[str, Any]] | None = Field(default=None, max_length=100)
    convVars: list[dict[str, Any]] | None = Field(default=None, max_length=100)
    viewport: dict[str, Any] | None = None


class WorkflowExecuteRequest(BaseModel):
    workflowId: str | None = Field(default=None, max_length=96)
    workflowName: str | None = Field(default=None, max_length=120)
    nodes: list[dict[str, Any]] = Field(default_factory=list, max_length=200)
    edges: list[dict[str, Any]] = Field(default_factory=list, max_length=400)
    inputs: dict[str, Any] = Field(default_factory=dict)
    envVars: list[dict[str, Any]] = Field(default_factory=list, max_length=100)
    convVars: list[dict[str, Any]] = Field(default_factory=list, max_length=100)
    overriddenRuntimeValues: dict[str, Any] = Field(default_factory=dict)
    targetNodeId: str | None = Field(default=None, max_length=96)
    startFromNodeId: str | None = Field(default=None, max_length=96)
    allowExternalHttp: bool = True


class WorkflowRunStepResult(BaseModel):
    id: str
    nodeId: str
    title: str
    nodeType: str
    status: str
    startOffsetMs: int = 0
    durationMs: int
    tokens: int | None = None
    usage: dict[str, int] | None = None
    inputs: dict[str, Any] = Field(default_factory=dict)
    processData: dict[str, Any] = Field(default_factory=dict)
    outputs: dict[str, Any] = Field(default_factory=dict)
    error: str | None = None
    startedAt: str
    parentStepId: str | None = None
    iterationIndex: int | None = None


class WorkflowExecuteResponse(BaseModel):
    id: str
    workflowId: str | None = None
    workflowName: str | None = None
    mode: str
    status: str
    startedAt: str
    finishedAt: str | None = None
    durationMs: int
    totalTokens: int
    inputs: dict[str, Any]
    outputs: dict[str, Any]
    runtimeValues: dict[str, Any]
    steps: list[WorkflowRunStepResult]
    error: str | None = None
    persisted: bool | None = None
    origin: str | None = None
