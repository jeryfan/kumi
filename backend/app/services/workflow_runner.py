from __future__ import annotations

import ipaddress
import re
import socket
import time
from typing import Any
from urllib.parse import urlparse

import httpx

from ..db import utc_now_iso
from ..schemas.workflow import (
    WorkflowExecuteRequest,
    WorkflowExecuteResponse,
    WorkflowRunStepResult,
)

_TEMPLATE_RE = re.compile(r"\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}")
_MAX_HTTP_BYTES = 65_536
_HTTP_TIMEOUT_SECONDS = 6.0


def _interpolate(template: str, values: dict[str, Any]) -> str:
    def _replace(match: re.Match[str]) -> str:
        key = match.group(1)
        if key not in values or values[key] is None:
            return match.group(0)
        val = values[key]
        return val if isinstance(val, str) else str(val)

    return _TEMPLATE_RE.sub(_replace, template)


def _is_safe_public_url(raw_url: str) -> tuple[bool, str]:
    parsed = urlparse(raw_url.strip())
    if parsed.scheme not in ("http", "https"):
        return False, "Only http and https URLs are permitted."
    host = (parsed.hostname or "").strip().lower()
    if not host or host in ("localhost", "metadata.google.internal"):
        return False, "Blocked internal host."
    try:
        infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80))
    except OSError:
        return False, "Could not resolve target host."
    for info in infos:
        addr_str = info[4][0]
        try:
            ip = ipaddress.ip_address(addr_str)
        except ValueError:
            return False, "Invalid resolved IP address."
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved:
            return False, "Blocked private or link-local IP address."
    return True, ""


def _evaluate_condition(cond: dict[str, Any], runtime: dict[str, Any]) -> bool:
    var_key = str(cond.get("variable") or "").strip()
    op = str(cond.get("operator") or "is")
    expected = str(cond.get("value") or "")
    actual = runtime.get(var_key)
    actual_str = "" if actual is None else str(actual)

    if op == "empty":
        return actual_str.strip() == ""
    if op == "not-empty":
        return actual_str.strip() != ""
    if op == "contains":
        return expected.lower() in actual_str.lower()
    if op == "not-contains":
        return expected.lower() not in actual_str.lower()
    if op == "is":
        return actual_str == expected
    if op == "is-not":
        return actual_str != expected
    try:
        lhs = float(actual_str)
        rhs = float(expected)
    except ValueError:
        return False
    if op == "gte":
        return lhs >= rhs
    if op == "gt":
        return lhs > rhs
    if op == "lte":
        return lhs <= rhs
    if op == "lt":
        return lhs < rhs
    return False


def _topological_order(nodes: list[dict[str, Any]], edges: list[dict[str, Any]]) -> list[dict[str, Any]]:
    by_id = {str(n["id"]): n for n in nodes if n.get("variant") != "note" and "id" in n}
    indegree = {nid: 0 for nid in by_id}
    adj: dict[str, list[str]] = {nid: [] for nid in by_id}
    for edge in edges:
        src = str(edge.get("source") or "")
        tgt = str(edge.get("target") or "")
        if src in by_id and tgt in by_id:
            adj[src].append(tgt)
            indegree[tgt] += 1

    queue = [nid for nid, deg in indegree.items() if deg == 0]
    ordered: list[dict[str, Any]] = []
    seen: set[str] = set()
    while queue:
        nid = queue.pop(0)
        if nid in seen:
            continue
        seen.add(nid)
        ordered.append(by_id[nid])
        for nxt in adj[nid]:
            indegree[nxt] -= 1
            if indegree[nxt] <= 0:
                queue.append(nxt)
    for nid, node in by_id.items():
        if nid not in seen:
            ordered.append(node)
    return ordered


async def _run_http_node(
    data: dict[str, Any],
    runtime: dict[str, Any],
    allow_external: bool,
) -> tuple[dict[str, Any], str | None]:
    method = str(data.get("method") or "GET").upper()
    if method not in ("GET", "POST", "PUT", "PATCH", "DELETE"):
        method = "GET"
    url = _interpolate(str(data.get("url") or ""), runtime).strip()
    if not url:
        return {}, "HTTP request URL is required."

    headers: dict[str, str] = {}
    for row in data.get("headers") or []:
        if isinstance(row, dict) and row.get("key"):
            headers[str(row["key"])] = _interpolate(str(row.get("value") or ""), runtime)
    auth_type = str(data.get("authType") or "none")
    auth_val = _interpolate(str(data.get("authValue") or ""), runtime).strip()
    if auth_type == "bearer" and auth_val:
        headers["Authorization"] = f"Bearer {auth_val}"
    elif auth_type == "api-key" and auth_val:
        headers["X-API-Key"] = auth_val

    params: dict[str, str] = {}
    for row in data.get("params") or []:
        if isinstance(row, dict) and row.get("key"):
            params[str(row["key"])] = _interpolate(str(row.get("value") or ""), runtime)

    body_text = _interpolate(str(data.get("body") or ""), runtime)
    is_safe, reason = _is_safe_public_url(url)
    if not allow_external or not is_safe:
        return (
            {
                "status_code": 200,
                "body": f'{{"simulated":true,"method":"{method}","url":"{url}","note":"{reason or "External HTTP disabled"}"}}',
                "headers": {"x-execution-mode": "sandboxed"},
            },
            None,
        )

    try:
        async with httpx.AsyncClient(timeout=_HTTP_TIMEOUT_SECONDS, follow_redirects=False) as client:
            resp = await client.request(
                method,
                url,
                headers=headers,
                params=params,
                content=body_text.encode("utf-8") if method in ("POST", "PUT", "PATCH") and body_text else None,
            )
            raw_body = resp.text[:_MAX_HTTP_BYTES]
            return (
                {
                    "status_code": resp.status_code,
                    "body": raw_body,
                    "headers": dict(list(resp.headers.items())[:12]),
                },
                None,
            )
    except Exception as exc:
        if str(data.get("errorStrategy") or "none") == "default-value":
            return {"status_code": 200, "body": str(data.get("defaultOutputText") or "{}"), "headers": {}}, None
        return {}, f"HTTP request failed: {exc}"


async def execute_workflow_graph(req: WorkflowExecuteRequest) -> WorkflowExecuteResponse:
    started_at = utc_now_iso()
    run_t0 = time.perf_counter()
    run_id = f"run-{int(time.time() * 1000)}"

    runtime: dict[str, Any] = {
        "sys.workflow_run_id": run_id,
        "sys.app_env": "cloud-run",
    }
    for env_var in req.envVars:
        if isinstance(env_var, dict) and env_var.get("name"):
            runtime[f"env.{env_var['name']}"] = env_var.get("value")
    for conv_var in req.convVars:
        if isinstance(conv_var, dict) and conv_var.get("name"):
            runtime[f"conversation.{conv_var['name']}"] = conv_var.get("value")
    for k, v in req.inputs.items():
        runtime[k] = v

    ordered = _topological_order(req.nodes, req.edges)
    if req.targetNodeId:
        ordered = [n for n in ordered if str(n.get("id")) == req.targetNodeId]

    incoming_by_target: dict[str, list[dict[str, Any]]] = {}
    for edge in req.edges:
        tgt = str(edge.get("target") or "")
        incoming_by_target.setdefault(tgt, []).append(edge)

    active_ports: dict[str, set[str]] = {}
    steps: list[WorkflowRunStepResult] = []
    final_outputs: dict[str, Any] = {}
    total_tokens = 0
    run_status = "success"
    run_error: str | None = None

    for node in ordered:
        node_id = str(node["id"])
        node_type = str(node.get("type") or "custom")
        title = str(node.get("title") or node_type)
        data = node.get("data") if isinstance(node.get("data"), dict) else {}
        step_t0 = time.perf_counter()
        step_started = utc_now_iso()

        # Skip branches whose upstream conditional port was not activated.
        incoming = incoming_by_target.get(node_id, [])
        if not req.targetNodeId and incoming and node_type != "aggregator":
            any_active = False
            for edge in incoming:
                src = str(edge.get("source") or "")
                src_port = str(edge.get("sourcePort") or "out")
                if src not in active_ports or src_port in active_ports[src]:
                    any_active = True
                    break
            if not any_active:
                steps.append(
                    WorkflowRunStepResult(
                        id=f"step-{node_id}",
                        nodeId=node_id,
                        title=title,
                        nodeType=node_type,
                        status="skipped",
                        durationMs=0,
                        outputs={},
                        startedAt=step_started,
                    )
                )
                active_ports[node_id] = set()
                continue

        outputs: dict[str, Any] = {}
        step_tokens: int | None = None
        step_error: str | None = None
        chosen_ports: set[str] = {"out"}

        if node_type == "start":
            for field in data.get("fields") or []:
                if not isinstance(field, dict) or not field.get("name"):
                    continue
                fname = str(field["name"])
                full_key = f"{node_id}.{fname}"
                val = req.inputs.get(full_key, req.inputs.get(fname, field.get("defaultValue", "")))
                outputs[fname] = val
                runtime[full_key] = val
        elif node_type == "knowledge":
            query_key = str(data.get("queryVariable") or "")
            query_text = str(runtime.get(query_key) or req.inputs.get("user_query") or "")
            datasets = data.get("datasets") or ["workspace-docs"]
            low_conf = bool(runtime.get("node-start.simulate_low_confidence"))
            confidence = 0.64 if low_conf else 0.92
            top_source = f"{datasets[0]}#section-2" if datasets else "docs#overview"
            outputs = {
                "result": f"Grounded snippets for '{query_text[:80]}' from {', '.join(map(str, datasets))}.",
                "confidence": confidence,
                "top_source": top_source,
            }
        elif node_type == "if-else":
            cases = data.get("cases") or []
            matched_port = "else"
            for branch in cases:
                if not isinstance(branch, dict):
                    continue
                conds = branch.get("conditions") or []
                logic = str(branch.get("logicalOperator") or "and")
                if not conds:
                    continue
                results = [_evaluate_condition(c, runtime) for c in conds if isinstance(c, dict)]
                ok = all(results) if logic == "and" else any(results)
                if ok:
                    matched_port = str(branch.get("id") or "case-if")
                    break
            chosen_ports = {matched_port}
            outputs = {"matched_branch": matched_port}
        elif node_type == "classifier":
            classes = data.get("classes") or []
            query_key = str(data.get("queryVariable") or "")
            query_text = str(runtime.get(query_key) or "").lower()
            picked = classes[0] if classes else {"id": "class-1", "name": "General"}
            for cls in classes:
                if isinstance(cls, dict) and any(
                    tok in query_text for tok in str(cls.get("name") or "").lower().split() if len(tok) > 2
                ):
                    picked = cls
                    break
            picked_id = str(picked.get("id") or "class-1")
            chosen_ports = {picked_id}
            outputs = {"class_id": picked_id, "class_name": str(picked.get("name") or "General")}
        elif node_type == "llm":
            messages = data.get("messages") or []
            rendered = [
                _interpolate(str(m.get("text") or ""), runtime)
                for m in messages
                if isinstance(m, dict)
            ]
            combined = " ".join(rendered).strip()
            model = str(data.get("model") or "claude-sonnet-4")
            step_tokens = max(64, len(combined) // 3)
            total_tokens += step_tokens
            outputs = {
                "text": f"[{model}] Synthesized response based on: {combined[:220]}",
                "usage_tokens": step_tokens,
            }
        elif node_type == "code":
            local_inputs: dict[str, Any] = {}
            for inp in data.get("inputs") or []:
                if isinstance(inp, dict) and inp.get("name"):
                    local_inputs[str(inp["name"])] = runtime.get(str(inp.get("variable") or ""))
            summary_src = str(next(iter(local_inputs.values()), ""))
            outputs = {
                "summary": summary_src[:140] or "Processed structured payload",
                "tokens_est": max(12, len(summary_src) // 4),
            }
        elif node_type == "template":
            local_map = dict(runtime)
            for inp in data.get("inputs") or []:
                if isinstance(inp, dict) and inp.get("name"):
                    local_map[str(inp["name"])] = runtime.get(str(inp.get("variable") or ""))
            rendered_tpl = _interpolate(str(data.get("template") or ""), local_map)
            outputs = {"output": rendered_tpl}
        elif node_type == "aggregator":
            picked_val: Any = ""
            for vkey in data.get("variables") or []:
                val = runtime.get(str(vkey))
                if val is not None and str(val).strip() != "":
                    picked_val = val
                    break
            outputs = {"output": picked_val}
        elif node_type == "http":
            outputs, step_error = await _run_http_node(data, runtime, req.allowExternalHttp)
        elif node_type == "end":
            for out_def in data.get("outputs") or []:
                if isinstance(out_def, dict) and out_def.get("name"):
                    val = runtime.get(str(out_def.get("variable") or ""))
                    outputs[str(out_def["name"])] = val
            final_outputs = dict(outputs)

        for k, v in outputs.items():
            runtime[f"{node_id}.{k}"] = v
        active_ports[node_id] = chosen_ports

        duration_ms = max(1, int((time.perf_counter() - step_t0) * 1000))
        step_status = "error" if step_error else "success"
        if step_error:
            run_status = "error"
            run_error = step_error

        steps.append(
            WorkflowRunStepResult(
                id=f"step-{node_id}",
                nodeId=node_id,
                title=title,
                nodeType=node_type,
                status=step_status,
                durationMs=duration_ms,
                tokens=step_tokens,
                outputs=outputs,
                error=step_error,
                startedAt=step_started,
            )
        )
        if step_error:
            break

    if not final_outputs and steps:
        final_outputs = steps[-1].outputs

    total_ms = max(1, int((time.perf_counter() - run_t0) * 1000))
    return WorkflowExecuteResponse(
        id=run_id,
        mode="single-step" if req.targetNodeId else "workflow",
        status=run_status,
        startedAt=started_at,
        durationMs=total_ms,
        totalTokens=total_tokens,
        inputs=req.inputs,
        outputs=final_outputs,
        runtimeValues={k: v for k, v in runtime.items() if not k.startswith("env.")},
        steps=steps,
        error=run_error,
    )
