from __future__ import annotations

import asyncio
import base64
import ipaddress
import json
import re
import socket
import time
from collections.abc import AsyncIterator
from typing import Any
from urllib.parse import urlparse

import httpx

from ..db import utc_now_iso
from ..schemas.workflow import (
    WorkflowExecuteRequest,
    WorkflowExecuteResponse,
    WorkflowRunStepResult,
)
from .knowledge_search import search_knowledge_base
from .llm_client import generate_llm_response
from .sandbox import run_workflow_code

_TEMPLATE_VAR_RE = re.compile(r"\{\{\s*([^}]+?)\s*\}\}")
_FOR_BLOCK_RE = re.compile(r"\{%\s*for\s+([a-zA-Z_][a-zA-Z0-9_]*)\s+in\s+([a-zA-Z0-9_.-]+)\s*%\}([\s\S]*?)\{%\s*endfor\s*%\}")
_IF_BLOCK_RE = re.compile(
    r"\{%\s*if\s+([a-zA-Z0-9_.-]+)\s*%\}([\s\S]*?)(?:\{%\s*else\s*%\}([\s\S]*?))?\{%\s*endif\s*%\}"
)
_MAX_HTTP_BYTES = 65_536
_MAX_CONTAINER_ITERATIONS = 50


def _resolve_var(key: str, values: dict[str, Any]) -> Any:
    clean = key.strip()
    if clean in values:
        return values[clean]
    if "." in clean:
        parts = clean.split(".")
        # Try longest matching dotted key prefix (e.g. "node-1.result" then ".field")
        for split_idx in range(len(parts) - 1, 0, -1):
            prefix = ".".join(parts[:split_idx])
            if prefix in values:
                cur = values[prefix]
                for attr in parts[split_idx:]:
                    if isinstance(cur, dict) and attr in cur:
                        cur = cur[attr]
                    elif isinstance(cur, list) and attr.isdigit() and int(attr) < len(cur):
                        cur = cur[int(attr)]
                    else:
                        return None
                return cur
    return None


def _apply_filter(val: Any, filter_expr: str) -> Any:
    f = filter_expr.strip()
    if f == "upper":
        return str(val or "").upper()
    if f == "lower":
        return str(val or "").lower()
    if f == "trim":
        return str(val or "").strip()
    if f == "length":
        return len(val) if isinstance(val, (str, list, dict)) else 0
    if f == "json":
        return json.dumps(val, ensure_ascii=False)
    default_match = re.match(r"^default\((['\"])(.*)\1\)$", f)
    if default_match:
        return default_match.group(2) if (val is None or val == "") else val
    return val


def _render_template(template: str, values: dict[str, Any]) -> str:
    def _render_for(match: re.Match[str]) -> str:
        item_name, list_key, body = match.group(1), match.group(2), match.group(3)
        seq = _resolve_var(list_key, values)
        if not isinstance(seq, list):
            return ""
        chunks: list[str] = []
        for idx, item in enumerate(seq[:_MAX_CONTAINER_ITERATIONS]):
            scoped = dict(values)
            scoped[item_name] = item
            scoped["loop.index"] = idx
            if isinstance(item, dict):
                for k, v in item.items():
                    scoped[f"{item_name}.{k}"] = v
            chunks.append(_render_template(body, scoped))
        return "".join(chunks)

    def _render_if(match: re.Match[str]) -> str:
        cond_key, yes_body, no_body = match.group(1), match.group(2), match.group(3) or ""
        val = _resolve_var(cond_key, values)
        truthy = bool(val) and str(val).strip().lower() not in ("", "false", "0", "none")
        return _render_template(yes_body if truthy else no_body, values)

    rendered = _FOR_BLOCK_RE.sub(_render_for, template)
    rendered = _IF_BLOCK_RE.sub(_render_if, rendered)

    def _replace_var(match: re.Match[str]) -> str:
        raw_expr = match.group(1).strip()
        segments = [seg.strip() for seg in raw_expr.split("|")]
        var_name = segments[0]
        val = _resolve_var(var_name, values)
        if val is None and len(segments) == 1:
            return match.group(0)
        for filt in segments[1:]:
            val = _apply_filter(val, filt)
        if val is None:
            return ""
        if isinstance(val, (dict, list)):
            return json.dumps(val, ensure_ascii=False)
        return val if isinstance(val, str) else str(val)

    return _TEMPLATE_VAR_RE.sub(_replace_var, rendered)


def _is_safe_public_url(raw_url: str) -> tuple[bool, str]:
    parsed = urlparse(raw_url.strip())
    if parsed.scheme not in ("http", "https"):
        return False, "Only http and https URLs are permitted."
    host = (parsed.hostname or "").strip().lower()
    if not host or host in ("localhost", "metadata.google.internal", "metadata"):
        return False, f"Blocked internal host '{host or raw_url}'."
    try:
        literal_ip = ipaddress.ip_address(host)
        if (
            literal_ip.is_private
            or literal_ip.is_loopback
            or literal_ip.is_link_local
            or literal_ip.is_multicast
            or literal_ip.is_reserved
        ):
            return False, f"Blocked private or link-local IP address ({host})."
    except ValueError:
        pass
    try:
        infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80))
    except OSError:
        return False, f"Could not resolve target host '{host}'."
    for info in infos:
        addr_str = info[4][0]
        try:
            ip = ipaddress.ip_address(addr_str)
        except ValueError:
            return False, "Invalid resolved IP address."
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved:
            return False, f"Blocked private or link-local IP address ({addr_str})."
    return True, ""


_SECRET_MASK = "••••••••"


def _collect_secret_values(env_vars: list[dict[str, Any]]) -> list[str]:
    secrets: set[str] = set()
    for env_var in env_vars:
        if not isinstance(env_var, dict):
            continue
        explicit_flag = env_var.get("secret")
        vtype = str(env_var.get("valueType") or env_var.get("type") or "").strip().lower()
        is_secret = (
            explicit_flag is True
            or bool(env_var.get("isSecret"))
            or (explicit_flag is not False and vtype == "secret")
        )
        if not is_secret:
            continue
        raw_val = env_var.get("value")
        if raw_val is None:
            continue
        val_str = str(raw_val)
        if len(val_str) >= 4:
            secrets.add(val_str)
    return sorted(secrets, key=len, reverse=True)


def _redact_secrets(value: Any, secret_values: list[str]) -> Any:
    if not secret_values or value is None:
        return value
    if isinstance(value, str):
        masked = value
        for secret in secret_values:
            if secret in masked:
                masked = masked.replace(secret, _SECRET_MASK)
        return masked
    if isinstance(value, list):
        return [_redact_secrets(item, secret_values) for item in value]
    if isinstance(value, tuple):
        return [_redact_secrets(item, secret_values) for item in value]
    if isinstance(value, dict):
        return {
            (_redact_secrets(k, secret_values) if isinstance(k, str) else k): _redact_secrets(v, secret_values)
            for k, v in value.items()
        }
    return value


def _evaluate_condition(cond: dict[str, Any], runtime: dict[str, Any]) -> tuple[bool, dict[str, Any]]:
    var_key = str(cond.get("variable") or "").strip()
    op = str(cond.get("operator") or "is").strip().lower()
    rhs_mode = str(cond.get("valueMode") or cond.get("valueType") or cond.get("rhsMode") or "constant").strip().lower()
    raw_expected = cond.get("value")
    if rhs_mode == "variable":
        expected_val = _resolve_var(str(raw_expected or ""), runtime)
    elif isinstance(raw_expected, str) and "{{" in raw_expected:
        expected_val = _render_template(raw_expected, runtime)
    else:
        expected_val = raw_expected

    actual = _resolve_var(var_key, runtime)
    actual_str = "" if actual is None else str(actual)
    expected_str = "" if expected_val is None else str(expected_val)

    def _result(matched: bool) -> tuple[bool, dict[str, Any]]:
        return matched, {
            "variable": var_key,
            "operator": op,
            "actual": actual,
            "expected": expected_val,
            "matched": matched,
        }

    if op in ("empty", "is_empty"):
        if isinstance(actual, (list, dict)):
            return _result(len(actual) == 0)
        return _result(actual is None or actual_str.strip() == "")
    if op in ("not-empty", "not_empty", "is_not_empty"):
        if isinstance(actual, (list, dict)):
            return _result(len(actual) > 0)
        return _result(actual is not None and actual_str.strip() != "")
    if op in ("is-true", "is_true"):
        return _result(actual is True or actual_str.strip().lower() == "true")
    if op in ("is-false", "is_false"):
        return _result(actual is False or actual_str.strip().lower() == "false")
    if op in ("is", "equals", "=="):
        if isinstance(actual, (int, float)) and not isinstance(actual, bool):
            try:
                return _result(float(actual) == float(expected_str))
            except ValueError:
                pass
        return _result(actual_str == expected_str)
    if op in ("is-not", "is_not", "not_equals", "!="):
        if isinstance(actual, (int, float)) and not isinstance(actual, bool):
            try:
                return _result(float(actual) != float(expected_str))
            except ValueError:
                pass
        return _result(actual_str != expected_str)
    if op == "contains":
        if isinstance(actual, list):
            return _result(expected_val in actual or expected_str in [str(x) for x in actual])
        return _result(expected_str.lower() in actual_str.lower())
    if op in ("not-contains", "not_contains"):
        if isinstance(actual, list):
            return _result(expected_val not in actual and expected_str not in [str(x) for x in actual])
        return _result(expected_str.lower() not in actual_str.lower())
    if op in ("starts-with", "starts_with"):
        return _result(actual_str.lower().startswith(expected_str.lower()))
    if op in ("ends-with", "ends_with"):
        return _result(actual_str.lower().endswith(expected_str.lower()))
    if op == "in":
        items = expected_val if isinstance(expected_val, list) else [x.strip() for x in expected_str.split(",") if x.strip()]
        return _result(actual_str in [str(x) for x in items])
    if op in ("not-in", "not_in"):
        items = expected_val if isinstance(expected_val, list) else [x.strip() for x in expected_str.split(",") if x.strip()]
        return _result(actual_str not in [str(x) for x in items])
    if op == "regex":
        try:
            return _result(bool(re.search(expected_str, actual_str)))
        except re.error:
            return _result(False)
    if op in ("gt", ">", "gte", ">=", "lt", "<", "lte", "<="):
        try:
            lhs = float(actual_str)
            rhs = float(expected_str)
        except ValueError:
            return _result(False)
        if op in ("gt", ">"):
            return _result(lhs > rhs)
        if op in ("gte", ">="):
            return _result(lhs >= rhs)
        if op in ("lt", "<"):
            return _result(lhs < rhs)
        return _result(lhs <= rhs)
    return _result(False)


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


def _reachable_from(start_id: str, edges: list[dict[str, Any]]) -> set[str]:
    adj: dict[str, list[str]] = {}
    for edge in edges:
        src = str(edge.get("source") or "")
        tgt = str(edge.get("target") or "")
        if src and tgt:
            adj.setdefault(src, []).append(tgt)
    visited: set[str] = set()
    stack = [start_id]
    while stack:
        cur = stack.pop()
        if cur in visited:
            continue
        visited.add(cur)
        stack.extend(adj.get(cur, []))
    return visited


async def _run_http_node(
    data: dict[str, Any],
    runtime: dict[str, Any],
    allow_external: bool,
) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any], str | None, set[str]]:
    method = str(data.get("method") or "GET").upper()
    if method not in ("GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"):
        method = "GET"
    url = _render_template(str(data.get("url") or ""), runtime).strip()
    timeout_ms = max(500, min(30_000, int(data.get("timeoutMs") or 6000)))
    timeout_s = timeout_ms / 1000.0
    retry_enabled = bool(data.get("retryEnabled", False))
    max_retries = max(0, min(3, int(data.get("maxRetries") or 0))) if retry_enabled else 0
    error_strategy = str(data.get("errorStrategy") or "fail").strip().lower()
    body_type = str(data.get("bodyType") or "none").strip().lower()

    headers: dict[str, str] = {}
    for row in data.get("headers") or []:
        if isinstance(row, dict) and row.get("key"):
            headers[str(row["key"])] = _render_template(str(row.get("value") or ""), runtime)

    auth_type = str(data.get("authType") or "none").strip().lower()
    auth_val = _render_template(str(data.get("authValue") or ""), runtime).strip()
    auth_header = str(data.get("authHeader") or "X-API-Key").strip() or "X-API-Key"
    if auth_type == "bearer" and auth_val:
        headers["Authorization"] = f"Bearer {auth_val}"
    elif auth_type == "api-key" and auth_val:
        headers[auth_header] = auth_val
    elif auth_type == "basic" and auth_val:
        if ":" in auth_val:
            encoded = base64.b64encode(auth_val.encode("utf-8")).decode("ascii")
        else:
            user = _render_template(str(data.get("authUsername") or ""), runtime)
            encoded = base64.b64encode(f"{user}:{auth_val}".encode("utf-8")).decode("ascii")
        headers["Authorization"] = f"Basic {encoded}"

    params: dict[str, str] = {}
    for row in data.get("params") or []:
        if isinstance(row, dict) and row.get("key"):
            params[str(row["key"])] = _render_template(str(row.get("value") or ""), runtime)

    body_text = _render_template(str(data.get("body") or ""), runtime)
    step_inputs = {
        "method": method,
        "url": url,
        "params": params,
        "bodyType": body_type,
        "timeoutMs": timeout_ms,
        "authType": auth_type,
    }
    process_data: dict[str, Any] = {
        "timeoutMs": timeout_ms,
        "maxRetries": max_retries,
        "errorStrategy": error_strategy,
        "attempts": 0,
    }

    def _handle_failure(
        err_msg: str,
        status_code: int = 0,
        raw_body: str = "",
    ) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any], str | None, set[str]]:
        if error_strategy == "default-value":
            default_body = _render_template(str(data.get("defaultOutputText") or "{}"), runtime)
            process_data["fallbackApplied"] = "default-value"
            process_data["originalError"] = err_msg
            return step_inputs, process_data, {"status_code": status_code, "body": default_body, "headers": {}, "error": err_msg}, None, {"out"}
        if error_strategy == "fail-branch":
            process_data["routedTo"] = "fail-branch"
            return step_inputs, process_data, {"status_code": status_code, "body": raw_body, "headers": {}, "error": err_msg}, err_msg, {"fail-branch"}
        return step_inputs, process_data, {"status_code": status_code, "body": raw_body, "error": err_msg}, err_msg, set()

    if not url:
        return _handle_failure("HTTP request URL is required.")
    if not allow_external:
        return _handle_failure("External HTTP execution is disabled for this run.")
    is_safe, reason = _is_safe_public_url(url)
    if not is_safe:
        return _handle_failure(f"SSRF guard blocked request: {reason}")

    req_kwargs: dict[str, Any] = {"headers": headers, "params": params}
    if method in ("POST", "PUT", "PATCH") and body_type != "none":
        if body_type == "json":
            try:
                req_kwargs["json"] = json.loads(body_text) if body_text.strip() else {}
            except json.JSONDecodeError as exc:
                return _handle_failure(f"Invalid JSON request body: {exc.msg}")
        elif body_type == "x-www-form-urlencoded":
            form_map: dict[str, str] = {}
            for row in data.get("bodyFields") or []:
                if isinstance(row, dict) and row.get("key"):
                    form_map[str(row["key"])] = _render_template(str(row.get("value") or ""), runtime)
            if not form_map and body_text.strip():
                try:
                    loaded = json.loads(body_text)
                    if isinstance(loaded, dict):
                        form_map = {str(k): str(v) for k, v in loaded.items()}
                except json.JSONDecodeError:
                    for part in body_text.split("&"):
                        if "=" in part:
                            k, v = part.split("=", 1)
                            form_map[k.strip()] = v.strip()
            req_kwargs["data"] = form_map
        elif body_type == "form-data":
            files_payload: list[tuple[str, tuple[None, str]]] = []
            for row in data.get("bodyFields") or []:
                if isinstance(row, dict) and row.get("key"):
                    files_payload.append((str(row["key"]), (None, _render_template(str(row.get("value") or ""), runtime))))
            if not files_payload and body_text.strip():
                try:
                    loaded = json.loads(body_text)
                    if isinstance(loaded, dict):
                        files_payload = [(str(k), (None, str(v))) for k, v in loaded.items()]
                except json.JSONDecodeError:
                    files_payload = [("payload", (None, body_text))]
            req_kwargs["files"] = files_payload
        else:
            req_kwargs["content"] = body_text.encode("utf-8")

    last_error = ""
    last_status = 0
    for attempt in range(max_retries + 1):
        process_data["attempts"] = attempt + 1
        try:
            async with httpx.AsyncClient(timeout=timeout_s, follow_redirects=False) as client:
                resp = await client.request(method, url, **req_kwargs)
            last_status = resp.status_code
            raw_body = resp.text[:_MAX_HTTP_BYTES]
            parsed_json: Any = None
            try:
                parsed_json = resp.json()
            except Exception:
                # Why: Non-JSON HTTP responses (plain text/HTML) are valid; omit parsed json field when body is not JSON.
                parsed_json = None
            if resp.status_code >= 500 and attempt < max_retries:
                last_error = f"HTTP {resp.status_code}"
                await asyncio.sleep(0.2 * (attempt + 1))
                continue
            out: dict[str, Any] = {
                "status_code": resp.status_code,
                "body": raw_body,
                "headers": dict(list(resp.headers.items())[:16]),
            }
            if parsed_json is not None:
                out["json"] = parsed_json
            if resp.status_code >= 400 and error_strategy in ("none", "fail", "fail-branch", "default-value"):
                return _handle_failure(
                    f"HTTP request returned status {resp.status_code}.",
                    resp.status_code,
                    raw_body,
                )
            return step_inputs, process_data, out, None, {"out"}
        except Exception as exc:
            last_error = f"HTTP request failed: {exc}"
            if attempt < max_retries:
                await asyncio.sleep(0.2 * (attempt + 1))
                continue
    return _handle_failure(last_error or "HTTP request failed.", last_status)


def _extract_parameters_deterministic(
    text: str,
    params: list[dict[str, Any]],
) -> tuple[dict[str, Any], list[str]]:
    extracted: dict[str, Any] = {}
    missing_required: list[str] = []

    parsed_json: dict[str, Any] = {}
    json_match = re.search(r"\{[\s\S]*\}", text)
    if json_match:
        try:
            candidate = json.loads(json_match.group(0))
            if isinstance(candidate, dict):
                parsed_json = candidate
        except json.JSONDecodeError:
            pass

    for param in params:
        if not isinstance(param, dict) or not param.get("name"):
            continue
        name = str(param["name"])
        ptype = str(param.get("type") or "string").lower()
        required = bool(param.get("required", False))
        options = [str(o) for o in (param.get("options") or []) if str(o).strip()]
        val: Any = None

        if name in parsed_json:
            val = parsed_json[name]
        else:
            kv_match = re.search(rf"(?i)\b{re.escape(name)}\b\s*[:=]\s*([^\n,;]+)", text)
            if kv_match:
                val = kv_match.group(1).strip().strip('"').strip("'")

        if val is None and options:
            low_text = text.lower()
            for opt in options:
                if opt.lower() in low_text:
                    val = opt
                    break

        if val is None:
            low_name = name.lower()
            if "email" in low_name:
                m = re.search(r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}", text)
                val = m.group(0) if m else None
            elif "url" in low_name or "link" in low_name:
                m = re.search(r"https?://\S+", text)
                val = m.group(0) if m else None
            elif "date" in low_name:
                m = re.search(r"\b\d{4}-\d{2}-\d{2}\b", text)
                val = m.group(0) if m else None
            elif ptype == "number":
                m = re.search(r"-?\d+(?:\.\d+)?", text)
                val = float(m.group(0)) if m else None
            elif ptype == "boolean":
                if re.search(r"(?i)\b(true|yes|enabled)\b", text):
                    val = True
                elif re.search(r"(?i)\b(false|no|disabled)\b", text):
                    val = False

        if val is not None:
            if ptype == "number" and not isinstance(val, (int, float)):
                num_m = re.search(r"-?\d+(?:\.\d+)?", str(val).replace(",", ""))
                if num_m:
                    num = float(num_m.group(0))
                    val = int(num) if num.is_integer() else num
            elif ptype == "boolean" and not isinstance(val, bool):
                val = str(val).strip().lower() in ("true", "1", "yes", "on")
            elif ptype == "array" and not isinstance(val, list):
                val = [x.strip() for x in str(val).split(",") if x.strip()]
            extracted[name] = val
        elif required:
            missing_required.append(name)
            extracted[name] = None
        else:
            extracted[name] = param.get("defaultValue")

    return extracted, missing_required


def _coerce_iterable(raw: Any) -> list[Any]:
    if isinstance(raw, list):
        return raw
    if isinstance(raw, dict):
        return list(raw.values())
    if isinstance(raw, str):
        clean = raw.strip()
        if not clean:
            return []
        try:
            loaded = json.loads(clean)
            if isinstance(loaded, list):
                return loaded
        except json.JSONDecodeError:
            pass
        if "\n" in clean:
            return [line.strip() for line in clean.splitlines() if line.strip()]
        return [part.strip() for part in clean.split(",") if part.strip()]
    return [] if raw is None else [raw]


def _apply_assigner(data: dict[str, Any], runtime: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    assignments = data.get("items") or data.get("assignments") or []
    changes: dict[str, Any] = {}
    audit: list[dict[str, Any]] = []
    for item in assignments:
        if not isinstance(item, dict):
            continue
        target = str(item.get("targetVariable") or item.get("variable") or "").strip()
        if not target:
            continue
        op = str(item.get("operation") or item.get("mode") or "overwrite").strip().lower()
        val_mode = str(item.get("valueMode") or item.get("inputMode") or "variable").strip().lower()
        if val_mode == "variable" and item.get("valueVariable"):
            rhs = _resolve_var(str(item["valueVariable"]), runtime)
        else:
            raw_v = item.get("value")
            rhs = _render_template(raw_v, runtime) if isinstance(raw_v, str) and "{{" in raw_v else raw_v

        before = runtime.get(target)
        after = before
        if op in ("overwrite", "set"):
            after = rhs
        elif op == "clear":
            after = [] if isinstance(before, list) else ({} if isinstance(before, dict) else "")
        elif op == "append":
            base_list = list(before) if isinstance(before, list) else ([] if before is None else [before])
            base_list.append(rhs)
            after = base_list
        elif op == "extend":
            base_list = list(before) if isinstance(before, list) else ([] if before is None else [before])
            if isinstance(rhs, list):
                base_list.extend(rhs)
            elif rhs is not None:
                base_list.append(rhs)
            after = base_list
        elif op in ("add", "subtract", "multiply", "divide"):
            try:
                lhs_n = float(before or 0)
                rhs_n = float(rhs or 0)
                if op == "add":
                    res_n = lhs_n + rhs_n
                elif op == "subtract":
                    res_n = lhs_n - rhs_n
                elif op == "multiply":
                    res_n = lhs_n * rhs_n
                else:
                    res_n = lhs_n / rhs_n if rhs_n != 0 else lhs_n
                after = int(res_n) if res_n.is_integer() else round(res_n, 6)
            except (TypeError, ValueError):
                after = before
        runtime[target] = after
        changes[target] = after
        audit.append({"target": target, "operation": op, "before": before, "after": after})
    return changes, {"mutations": audit}


async def stream_workflow_graph(
    req: WorkflowExecuteRequest,
    *,
    owner_id: str | None = None,
) -> AsyncIterator[tuple[str, dict[str, Any]]]:
    started_at = utc_now_iso()
    run_t0 = time.perf_counter()
    run_id = f"run-{int(time.time() * 1000)}"
    mode = "single-step" if req.targetNodeId else "workflow"
    secret_values = _collect_secret_values(req.envVars)

    def _redact(value: Any) -> Any:
        return _redact_secrets(value, secret_values)

    def _redact_err(value: str | None) -> str | None:
        return _redact_secrets(value, secret_values) if value is not None else None

    runtime: dict[str, Any] = {
        "sys.workflow_run_id": run_id,
        "sys.app_env": "cloud-run",
        "sys.timestamp": started_at,
    }
    for env_var in req.envVars:
        if isinstance(env_var, dict) and env_var.get("name"):
            runtime[f"env.{env_var['name']}"] = env_var.get("value")
    for conv_var in req.convVars:
        if isinstance(conv_var, dict) and conv_var.get("name"):
            runtime[f"conversation.{conv_var['name']}"] = conv_var.get("value")
    for k, v in req.inputs.items():
        runtime[k] = v
    for k, v in req.overriddenRuntimeValues.items():
        runtime[k] = v

    def _commit_node_outputs(
        node_id: str,
        node_type: str,
        outputs: dict[str, Any],
        process_data: dict[str, Any],
        rt: dict[str, Any],
    ) -> None:
        mocked_keys: list[str] = []
        overridden = req.overriddenRuntimeValues
        for k, v in list(outputs.items()):
            full_key = f"{node_id}.{k}"
            if full_key in overridden:
                mocked_val = overridden[full_key]
                rt[full_key] = mocked_val
                outputs[k] = mocked_val
                mocked_keys.append(full_key)
            elif node_type == "start" and k in overridden:
                mocked_val = overridden[k]
                rt[full_key] = mocked_val
                outputs[k] = mocked_val
                mocked_keys.append(full_key)
            else:
                rt[full_key] = v
        if mocked_keys:
            process_data["mockedKeys"] = mocked_keys

    yield (
        "run_start",
        {
            "id": run_id,
            "workflowId": req.workflowId,
            "workflowName": req.workflowName,
            "mode": mode,
            "startedAt": started_at,
        },
    )

    all_nodes = [n for n in req.nodes if n.get("variant") != "note" and "id" in n]
    children_by_parent: dict[str, list[dict[str, Any]]] = {}
    top_nodes: list[dict[str, Any]] = []
    for node in all_nodes:
        parent_id = str(node.get("parentId") or "").strip()
        if parent_id:
            children_by_parent.setdefault(parent_id, []).append(node)
        else:
            top_nodes.append(node)

    incoming_by_target: dict[str, list[dict[str, Any]]] = {}
    for edge in req.edges:
        tgt = str(edge.get("target") or "")
        if tgt:
            incoming_by_target.setdefault(tgt, []).append(edge)

    steps: list[WorkflowRunStepResult] = []
    final_outputs: dict[str, Any] = {}
    total_tokens = 0
    run_status = "success"
    run_error: str | None = None

    async def _execute_node_list(
        nodes_to_run: list[dict[str, Any]],
        *,
        parent_step_id: str | None = None,
        iteration_index: int | None = None,
        check_activation: bool = True,
        scoped_runtime: dict[str, Any] | None = None,
        propagate_error: bool = True,
        step_sink: list[WorkflowRunStepResult] | None = None,
        error_box: list[str] | None = None,
    ) -> AsyncIterator[tuple[str, dict[str, Any]]]:
        nonlocal total_tokens, run_status, run_error, final_outputs
        rt = runtime if scoped_runtime is None else scoped_runtime
        target_steps = steps if step_sink is None else step_sink
        active_ports: dict[str, set[str]] = {}
        node_ids_in_scope = {str(n["id"]) for n in nodes_to_run}

        for node in nodes_to_run:
            node_id = str(node["id"])
            node_type = str(node.get("type") or "custom")
            title = str(node.get("title") or node_type)
            data = node.get("data") if isinstance(node.get("data"), dict) else {}
            step_t0 = time.perf_counter()
            start_offset_ms = max(0, int((step_t0 - run_t0) * 1000))
            step_started = utc_now_iso()
            step_id = (
                f"{parent_step_id}--iter-{iteration_index}--{node_id}"
                if parent_step_id is not None and iteration_index is not None
                else f"step-{node_id}"
            )

            incoming = [e for e in incoming_by_target.get(node_id, []) if str(e.get("source") or "") in node_ids_in_scope]
            if check_activation and incoming:
                any_active = False
                for edge in incoming:
                    src = str(edge.get("source") or "")
                    src_port = str(edge.get("sourcePort") or "out")
                    if src not in active_ports or src_port in active_ports[src]:
                        any_active = True
                        break
                if not any_active:
                    skipped_step = WorkflowRunStepResult(
                        id=step_id,
                        nodeId=node_id,
                        title=title,
                        nodeType=node_type,
                        status="skipped",
                        startOffsetMs=start_offset_ms,
                        durationMs=0,
                        inputs={},
                        processData={"skipped": True, "reason": "Upstream branch not activated", "activePorts": []},
                        outputs={},
                        startedAt=step_started,
                        parentStepId=parent_step_id,
                        iterationIndex=iteration_index,
                    )
                    target_steps.append(skipped_step)
                    active_ports[node_id] = set()
                    yield ("step_end", skipped_step.model_dump())
                    continue

            yield (
                "step_start",
                {
                    "id": step_id,
                    "nodeId": node_id,
                    "title": title,
                    "nodeType": node_type,
                    "status": "running",
                    "startOffsetMs": start_offset_ms,
                    "startedAt": step_started,
                    "parentStepId": parent_step_id,
                    "iterationIndex": iteration_index,
                },
            )

            step_inputs: dict[str, Any] = {}
            process_data: dict[str, Any] = {}
            outputs: dict[str, Any] = {}
            step_tokens: int | None = None
            step_usage: dict[str, int] | None = None
            step_error: str | None = None
            chosen_ports: set[str] = {"out"}
            halt_on_error = True

            if node_type == "start":
                for field in data.get("fields") or []:
                    if not isinstance(field, dict) or not field.get("name"):
                        continue
                    fname = str(field["name"])
                    full_key = f"{node_id}.{fname}"
                    is_overridden = full_key in req.overriddenRuntimeValues or fname in req.overriddenRuntimeValues
                    if full_key in req.overriddenRuntimeValues:
                        val = req.overriddenRuntimeValues[full_key]
                    elif fname in req.overriddenRuntimeValues:
                        val = req.overriddenRuntimeValues[fname]
                    else:
                        val = req.inputs.get(full_key, req.inputs.get(fname, field.get("defaultValue", "")))
                    if not is_overridden:
                        ftype = str(field.get("type") or "text")
                        if ftype == "number" and isinstance(val, str) and val.strip():
                            try:
                                num = float(val)
                                val = int(num) if num.is_integer() else num
                            except ValueError:
                                # Why: Preserve non-numeric string input if user supplied an unparseable value.
                                pass
                        elif ftype == "boolean" and isinstance(val, str):
                            val = val.strip().lower() in ("true", "1", "yes")
                    step_inputs[fname] = val
                    outputs[fname] = val
                process_data = {"fieldCount": len(outputs)}

            elif node_type == "knowledge":
                query_key = str(data.get("queryVariable") or "")
                query_val = _resolve_var(query_key, rt) if query_key else None
                query_text = str(
                    query_val
                    if query_val is not None
                    else _render_template(str(data.get("query") or ""), rt) or req.inputs.get("user_query") or ""
                ).strip()
                datasets = [str(d) for d in (data.get("datasets") or []) if str(d).strip()]
                top_k = max(1, min(20, int(data.get("topK") or 3)))
                score_threshold_enabled = bool(data.get("scoreThresholdEnabled", True))
                raw_score_threshold = float(data.get("scoreThreshold") if data.get("scoreThreshold") is not None else 0.2)
                effective_score_threshold = raw_score_threshold if score_threshold_enabled else 0.0
                retrieval_mode = str(data.get("retrievalMode") or "hybrid").strip().lower()
                if retrieval_mode not in ("vector", "full-text", "hybrid"):
                    retrieval_mode = "hybrid"
                rerank_enabled = bool(data.get("rerankEnabled", False))
                step_inputs = {
                    "query": query_text,
                    "datasets": datasets,
                    "topK": top_k,
                    "scoreThresholdEnabled": score_threshold_enabled,
                    "scoreThreshold": effective_score_threshold,
                    "retrievalMode": retrieval_mode,
                }
                kb = search_knowledge_base(
                    query=query_text,
                    owner_id=owner_id,
                    datasets=datasets,
                    top_k=top_k,
                    score_threshold=effective_score_threshold,
                    rerank_enabled=rerank_enabled,
                    retrieval_mode=retrieval_mode,
                )
                outputs = {
                    "result": kb["result"],
                    "chunks": kb["chunks"],
                    "citations": kb["citations"],
                    "confidence": kb["confidence"],
                    "top_source": kb["top_source"],
                    "count": kb["count"],
                }
                process_data = {
                    "source": kb["source"],
                    "retrievalMode": kb.get("retrievalMode", retrieval_mode),
                    "scoreThresholdEnabled": score_threshold_enabled,
                    "scoreThreshold": effective_score_threshold,
                    "totalCandidates": kb["totalCandidates"],
                    "matchedCount": kb["count"],
                    "rerankEnabled": rerank_enabled,
                    "datasetFallback": kb["datasetFallback"],
                }

            elif node_type == "if-else":
                cases = data.get("cases") or []
                matched_port = "else"
                case_traces: list[dict[str, Any]] = []
                for branch in cases:
                    if not isinstance(branch, dict):
                        continue
                    conds = branch.get("conditions") or []
                    logic = str(branch.get("logicalOperator") or "and").lower()
                    if not conds:
                        continue
                    evals: list[dict[str, Any]] = []
                    flags: list[bool] = []
                    for cond in conds:
                        if not isinstance(cond, dict):
                            continue
                        ok_flag, detail = _evaluate_condition(cond, rt)
                        flags.append(ok_flag)
                        evals.append(detail)
                        if detail["variable"]:
                            step_inputs[detail["variable"]] = detail["actual"]
                    branch_ok = all(flags) if logic == "and" else any(flags)
                    case_id = str(branch.get("id") or "case-if")
                    case_traces.append({"caseId": case_id, "logicalOperator": logic, "matched": branch_ok, "conditions": evals})
                    if branch_ok and matched_port == "else":
                        matched_port = case_id
                chosen_ports = {matched_port}
                outputs = {
                    "matched_case": matched_port,
                    "matched_branch": matched_port,
                    "matched": matched_port != "else",
                }
                process_data = {"evaluations": case_traces}

            elif node_type == "classifier":
                classes = [c for c in (data.get("classes") or []) if isinstance(c, dict)]
                query_key = str(data.get("queryVariable") or "")
                query_text = str(_resolve_var(query_key, rt) or req.inputs.get("user_query") or "").strip()
                step_inputs = {"query": query_text, "classes": [str(c.get("name") or "") for c in classes]}
                picked = classes[0] if classes else {"id": "class-1", "name": "General"}
                best_score = 0.0
                q_low = query_text.lower()
                q_tokens = set(re.findall(r"[a-z0-9]+", q_low))
                scores: list[dict[str, Any]] = []
                for cls in classes:
                    cls_text = " ".join(
                        [
                            str(cls.get("name") or ""),
                            str(cls.get("description") or ""),
                            " ".join(str(ex) for ex in (cls.get("examples") or [])),
                        ]
                    ).lower()
                    cls_tokens = {t for t in re.findall(r"[a-z0-9]+", cls_text) if len(t) > 2}
                    overlap = len(q_tokens & cls_tokens)
                    score = round(overlap / max(1, len(cls_tokens)), 3) if cls_tokens else 0.0
                    scores.append({"id": cls.get("id"), "name": cls.get("name"), "score": score})
                    if score > best_score:
                        best_score = score
                        picked = cls
                picked_id = str(picked.get("id") or "class-1")
                chosen_ports = {picked_id}
                outputs = {
                    "class_id": picked_id,
                    "class_name": str(picked.get("name") or "General"),
                    "confidence": round(max(0.55, min(0.98, 0.55 + best_score * 0.43)), 2),
                }
                process_data = {"scores": scores, "model": str(data.get("model") or "claude-sonnet-4")}

            elif node_type == "llm":
                raw_messages = data.get("messages") or []
                rendered_messages: list[dict[str, str]] = []
                for m in raw_messages:
                    if not isinstance(m, dict):
                        continue
                    rendered_messages.append(
                        {
                            "role": str(m.get("role") or "user"),
                            "text": _render_template(str(m.get("text") or ""), rt),
                        }
                    )
                ctx_key = str(data.get("contextVariable") or "").strip()
                ctx_val = _resolve_var(ctx_key, rt) if ctx_key else ""
                ctx_text = json.dumps(ctx_val, ensure_ascii=False) if isinstance(ctx_val, (dict, list)) else str(ctx_val or "")
                model = str(data.get("model") or "claude-sonnet-4")
                temp = float(data["temperature"]) if data.get("temperatureEnabled", True) and data.get("temperature") is not None else None
                top_p = float(data["topP"]) if data.get("topPEnabled", True) and data.get("topP") is not None else None
                max_tok = int(data["maxTokens"]) if data.get("maxTokensEnabled", True) and data.get("maxTokens") is not None else None
                presence_penalty = (
                    float(data["presencePenalty"])
                    if data.get("presencePenaltyEnabled", True) and data.get("presencePenalty") is not None
                    else None
                )
                frequency_penalty = (
                    float(data["frequencyPenalty"])
                    if data.get("frequencyPenaltyEnabled", True) and data.get("frequencyPenalty") is not None
                    else None
                )
                raw_stops = data.get("stopSequences") if data.get("stopSequencesEnabled", True) else None
                stop_sequences: list[str] | None = None
                if isinstance(raw_stops, list):
                    cleaned_stops = [str(s) for s in raw_stops if isinstance(s, str) and s]
                    if cleaned_stops:
                        stop_sequences = cleaned_stops[:8]
                elif isinstance(raw_stops, str) and raw_stops.strip():
                    cleaned_stops = [part.strip() for part in raw_stops.split(",") if part.strip()]
                    if cleaned_stops:
                        stop_sequences = cleaned_stops[:8]
                resp_fmt = str(data.get("responseFormat") or "text").strip().lower()
                structured_schema = data.get("structuredSchema") if resp_fmt == "json" else None
                retry_enabled = bool(data.get("retryEnabled", False))
                max_retries = max(0, min(3, int(data.get("maxRetries") or 0))) if retry_enabled else 0
                error_strategy = str(data.get("errorStrategy") or "none").lower()

                step_inputs = {
                    "model": model,
                    "messages": rendered_messages,
                    "context": ctx_text[:500] if ctx_text else "",
                    "temperature": temp,
                    "maxTokens": max_tok,
                    "presencePenalty": presence_penalty,
                    "frequencyPenalty": frequency_penalty,
                    "stopSequences": stop_sequences,
                    "responseFormat": resp_fmt,
                }
                llm_res: dict[str, Any] | None = None
                last_exc = ""
                for attempt in range(max_retries + 1):
                    process_data["attempts"] = attempt + 1
                    try:
                        llm_res = await generate_llm_response(
                            model=model,
                            messages=rendered_messages,
                            context_text=ctx_text,
                            temperature=temp,
                            top_p=top_p,
                            max_tokens=max_tok,
                            presence_penalty=presence_penalty,
                            frequency_penalty=frequency_penalty,
                            stop_sequences=stop_sequences,
                            response_format=resp_fmt,
                            structured_schema=structured_schema,
                        )
                        break
                    except Exception as exc:
                        last_exc = str(exc)
                        if attempt < max_retries:
                            await asyncio.sleep(0.25 * (attempt + 1))

                if llm_res is not None:
                    step_usage = llm_res["usage"]
                    step_tokens = int(step_usage["totalTokens"])
                    total_tokens += step_tokens
                    outputs = {
                        "text": llm_res["text"],
                        "usage": step_usage,
                        "usage_tokens": step_tokens,
                        "model": model,
                    }
                    process_data["provider"] = llm_res["provider"]
                    process_data["responseFormat"] = resp_fmt
                    if structured_schema:
                        process_data["structuredSchemaApplied"] = True
                else:
                    if error_strategy == "default-value":
                        default_text = _render_template(str(data.get("defaultOutputText") or ""), rt)
                        outputs = {
                            "text": default_text,
                            "usage": {"promptTokens": 0, "completionTokens": 0, "totalTokens": 0},
                            "usage_tokens": 0,
                            "model": model,
                        }
                        process_data["fallbackApplied"] = "default-value"
                        process_data["originalError"] = last_exc
                    elif error_strategy == "fail-branch":
                        step_error = f"LLM error: {last_exc}"
                        chosen_ports = {"fail-branch"}
                        halt_on_error = False
                        process_data["routedTo"] = "fail-branch"
                    else:
                        step_error = f"LLM error: {last_exc}"
                        chosen_ports = set()

            elif node_type == "code":
                local_inputs: dict[str, Any] = {}
                for inp in data.get("inputs") or []:
                    if isinstance(inp, dict) and inp.get("name"):
                        local_inputs[str(inp["name"])] = _resolve_var(str(inp.get("variable") or ""), rt)
                step_inputs = dict(local_inputs)
                language = str(data.get("language") or "python")
                code_src = str(data.get("code") or "")
                output_defs = [o for o in (data.get("outputs") or []) if isinstance(o, dict)]
                error_strategy = str(data.get("errorStrategy") or "fail").lower()
                code_out, code_proc, code_err = await run_workflow_code(
                    language=language,
                    code=code_src,
                    inputs=local_inputs,
                    output_defs=output_defs,
                )
                process_data = code_proc
                if code_err:
                    if error_strategy == "default-value":
                        default_val = _render_template(str(data.get("defaultOutputText") or ""), rt)
                        outputs = {"output": default_val}
                        for out_def in output_defs:
                            out_name = str(out_def.get("name") or "").strip()
                            if out_name and out_name not in outputs:
                                outputs[out_name] = default_val
                        process_data["fallbackApplied"] = "default-value"
                        process_data["originalError"] = code_err
                    elif error_strategy == "fail-branch":
                        step_error = code_err
                        chosen_ports = {"fail-branch"}
                        halt_on_error = False
                        process_data["routedTo"] = "fail-branch"
                    else:
                        step_error = code_err
                        chosen_ports = set()
                else:
                    outputs = code_out

            elif node_type == "template":
                local_map = dict(rt)
                for inp in data.get("inputs") or []:
                    if isinstance(inp, dict) and inp.get("name"):
                        resolved = _resolve_var(str(inp.get("variable") or ""), rt)
                        local_map[str(inp["name"])] = resolved
                        step_inputs[str(inp["name"])] = resolved
                rendered_tpl = _render_template(str(data.get("template") or ""), local_map)
                outputs = {"output": rendered_tpl}
                process_data = {"renderedLength": len(rendered_tpl)}

            elif node_type == "parameter-extractor":
                query_key = str(data.get("queryVariable") or data.get("inputVariable") or "")
                src_text = str(_resolve_var(query_key, rt) or req.inputs.get("user_query") or "")
                params_def = [p for p in (data.get("parameters") or []) if isinstance(p, dict)]
                step_inputs = {"text": src_text[:400], "parameters": [p.get("name") for p in params_def]}
                extracted, missing = _extract_parameters_deterministic(src_text, params_def)
                outputs = {
                    **extracted,
                    "__is_success": 1 if not missing else 0,
                    "__reason": "" if not missing else f"Missing required fields: {', '.join(missing)}",
                }
                process_data = {"extractedKeys": list(extracted.keys()), "missingRequired": missing}

            elif node_type == "aggregator":
                agg_mode = str(data.get("mode") or "first-non-empty").lower()
                var_keys = [str(v) for v in (data.get("variables") or []) if str(v).strip()]
                resolved_items: list[tuple[str, Any]] = []
                for vkey in var_keys:
                    val = _resolve_var(vkey, rt)
                    step_inputs[vkey] = val
                    if val is not None and (not isinstance(val, str) or val.strip() != ""):
                        resolved_items.append((vkey, val))
                if agg_mode == "merge-list":
                    agg_out: Any = [v for _, v in resolved_items]
                elif agg_mode == "merge-object":
                    agg_out = {k: v for k, v in resolved_items}
                elif agg_mode == "concat":
                    agg_out = "\n".join(str(v) for _, v in resolved_items)
                else:
                    agg_out = resolved_items[0][1] if resolved_items else ""
                outputs = {"output": agg_out}
                process_data = {"mode": agg_mode, "matchedSources": [k for k, _ in resolved_items]}

            elif node_type == "assigner":
                changes, audit = _apply_assigner(data, rt)
                step_inputs = {"targets": list(changes.keys())}
                outputs = {"assigned": changes}
                process_data = audit

            elif node_type == "http":
                step_inputs, process_data, outputs, step_error, chosen_ports = await _run_http_node(
                    data, rt, req.allowExternalHttp
                )
                if step_error and "fail-branch" in chosen_ports:
                    halt_on_error = False

            elif node_type == "answer":
                tpl = str(data.get("answer") or data.get("template") or "")
                rendered_ans = _render_template(tpl, rt)
                step_inputs = {"template": tpl[:200]}
                outputs = {"answer": rendered_ans, "text": rendered_ans}
                process_data = {"streamed": True, "length": len(rendered_ans)}

            elif node_type == "end":
                for out_def in data.get("outputs") or []:
                    if isinstance(out_def, dict) and out_def.get("name"):
                        vkey = str(out_def.get("variable") or "")
                        val = _resolve_var(vkey, rt)
                        step_inputs[vkey or str(out_def["name"])] = val
                        outputs[str(out_def["name"])] = val
                process_data = {"outputCount": len(outputs)}

            elif node_type in ("iteration", "loop"):
                # Reserve slot in `target_steps` so container precedes its child steps in waterfall order.
                placeholder_idx = len(target_steps)
                target_steps.append(
                    WorkflowRunStepResult(
                        id=step_id,
                        nodeId=node_id,
                        title=title,
                        nodeType=node_type,
                        status="running",
                        startOffsetMs=start_offset_ms,
                        durationMs=0,
                        startedAt=step_started,
                        parentStepId=parent_step_id,
                        iterationIndex=iteration_index,
                    )
                )
                child_nodes = _topological_order(children_by_parent.get(node_id, []), req.edges)

                if node_type == "iteration":
                    iter_var = str(data.get("iteratorVariable") or data.get("inputVariable") or "")
                    items = _coerce_iterable(_resolve_var(iter_var, rt))[:_MAX_CONTAINER_ITERATIONS]
                    out_var = str(data.get("outputVariable") or "")
                    error_handling = str(data.get("errorHandling") or "terminated").strip().lower()
                    if error_handling not in ("terminated", "continue-on-error", "remove-abnormal"):
                        error_handling = "terminated"
                    parallel_mode = bool(data.get("parallelMode", False))
                    raw_concurrency = data.get("maxConcurrency")
                    try:
                        max_concurrency = max(1, min(10, int(raw_concurrency if raw_concurrency is not None else 4)))
                    except (TypeError, ValueError):
                        max_concurrency = 4

                    step_inputs = {
                        "iteratorVariable": iter_var,
                        "itemCount": len(items),
                        "parallelMode": parallel_mode,
                        "maxConcurrency": max_concurrency if parallel_mode else 1,
                        "errorHandling": error_handling,
                    }
                    collected: list[Any] = []
                    failed_items: list[dict[str, Any]] = []

                    def _extract_item_output(
                        iter_rt: dict[str, Any],
                        iter_steps: list[WorkflowRunStepResult],
                        fallback_item: Any,
                    ) -> Any:
                        if out_var:
                            return _resolve_var(out_var, iter_rt)
                        if iter_steps:
                            last_child_out = iter_steps[-1].outputs
                            return next(iter(last_child_out.values()), last_child_out)
                        return fallback_item

                    if parallel_mode and items:
                        sem = asyncio.Semaphore(max_concurrency)
                        cancel_event = asyncio.Event()
                        event_queue: asyncio.Queue[tuple[str, dict[str, Any]] | None] = asyncio.Queue()

                        async def _run_parallel_item(idx: int, item: Any) -> dict[str, Any]:
                            async with sem:
                                if cancel_event.is_set():
                                    return {"index": idx, "cancelled": True, "error": None, "value": None, "steps": [], "conv": {}}
                                iter_rt = dict(rt)
                                iter_rt[f"{node_id}.item"] = item
                                iter_rt[f"{node_id}.index"] = idx
                                iter_rt["item"] = item
                                iter_rt["index"] = idx
                                iter_steps: list[WorkflowRunStepResult] = []
                                iter_errors: list[str] = []
                                async for ev in _execute_node_list(
                                    child_nodes,
                                    parent_step_id=step_id,
                                    iteration_index=idx,
                                    check_activation=True,
                                    scoped_runtime=iter_rt,
                                    propagate_error=False,
                                    step_sink=iter_steps,
                                    error_box=iter_errors,
                                ):
                                    await event_queue.put(ev)
                                if iter_errors:
                                    if error_handling == "terminated":
                                        cancel_event.set()
                                    return {
                                        "index": idx,
                                        "cancelled": False,
                                        "error": iter_errors[0],
                                        "value": None,
                                        "steps": iter_steps,
                                        "conv": {},
                                    }
                                conv_updates = {
                                    k: v
                                    for k, v in iter_rt.items()
                                    if k.startswith("conversation.") and rt.get(k) != v
                                }
                                return {
                                    "index": idx,
                                    "cancelled": False,
                                    "error": None,
                                    "value": _extract_item_output(iter_rt, iter_steps, item),
                                    "steps": iter_steps,
                                    "conv": conv_updates,
                                }

                        async def _run_all_parallel() -> list[dict[str, Any]]:
                            try:
                                return list(await asyncio.gather(*(_run_parallel_item(i, it) for i, it in enumerate(items))))
                            finally:
                                await event_queue.put(None)

                        gather_task = asyncio.create_task(_run_all_parallel())
                        while True:
                            queued_ev = await event_queue.get()
                            if queued_ev is None:
                                break
                            yield queued_ev
                        parallel_results = await gather_task

                        for res in parallel_results:
                            if res["cancelled"]:
                                continue
                            target_steps.extend(res["steps"])
                            if res["error"]:
                                failed_items.append({"index": res["index"], "error": res["error"]})
                                if error_handling == "terminated":
                                    if step_error is None:
                                        step_error = res["error"]
                                    break
                                if error_handling == "continue-on-error":
                                    collected.append(None)
                                # remove-abnormal omits failed items cleanly
                            else:
                                for ck, cv in res["conv"].items():
                                    rt[ck] = cv
                                collected.append(res["value"])
                    else:
                        for idx, item in enumerate(items):
                            iter_rt = dict(rt)
                            iter_rt[f"{node_id}.item"] = item
                            iter_rt[f"{node_id}.index"] = idx
                            iter_rt["item"] = item
                            iter_rt["index"] = idx
                            iter_steps: list[WorkflowRunStepResult] = []
                            iter_errors: list[str] = []
                            async for ev in _execute_node_list(
                                child_nodes,
                                parent_step_id=step_id,
                                iteration_index=idx,
                                check_activation=True,
                                scoped_runtime=iter_rt,
                                propagate_error=False,
                                step_sink=iter_steps,
                                error_box=iter_errors,
                            ):
                                yield ev
                            target_steps.extend(iter_steps)
                            if iter_errors:
                                failed_items.append({"index": idx, "error": iter_errors[0]})
                                if error_handling == "terminated":
                                    step_error = iter_errors[0]
                                    break
                                if error_handling == "continue-on-error":
                                    collected.append(None)
                                continue
                            for ck, cv in iter_rt.items():
                                if ck.startswith("conversation.") and rt.get(ck) != cv:
                                    rt[ck] = cv
                            collected.append(_extract_item_output(iter_rt, iter_steps, item))

                    outputs = {"output": collected, "results": collected, "count": len(collected)}
                    process_data = {
                        "totalItems": len(items),
                        "completedItems": len(collected),
                        "failedItems": len(failed_items),
                        "childNodeCount": len(child_nodes),
                        "parallelMode": parallel_mode,
                        "maxConcurrency": max_concurrency if parallel_mode else 1,
                        "errorHandling": error_handling,
                    }
                    if failed_items:
                        process_data["errors"] = failed_items
                else:
                    max_iters = max(1, min(_MAX_CONTAINER_ITERATIONS, int(data.get("maxIterations") or 5)))
                    loop_vars = data.get("loopVars") or data.get("variables") or []
                    loop_var_names: list[str] = []
                    for lv in loop_vars:
                        if isinstance(lv, dict) and lv.get("name"):
                            lname = str(lv["name"])
                            loop_var_names.append(lname)
                            init_val = lv.get("value")
                            rt[f"loop.{lname}"] = init_val
                            rt[f"{node_id}.{lname}"] = init_val
                    break_conds = [c for c in (data.get("breakConditions") or []) if isinstance(c, dict)]
                    break_logic = str(data.get("breakLogicalOperator") or "and").lower()
                    step_inputs = {"maxIterations": max_iters, "loopVars": loop_var_names}
                    completed = 0
                    terminated_by = "max-iterations"
                    last_iter_out: Any = None
                    for idx in range(max_iters):
                        rt["loop.index"] = idx
                        rt[f"{node_id}.index"] = idx
                        before_len = len(target_steps)
                        loop_errors: list[str] = []
                        async for ev in _execute_node_list(
                            child_nodes,
                            parent_step_id=step_id,
                            iteration_index=idx,
                            check_activation=True,
                            scoped_runtime=rt,
                            propagate_error=False,
                            step_sink=target_steps,
                            error_box=loop_errors,
                        ):
                            yield ev
                        completed += 1
                        if loop_errors:
                            step_error = loop_errors[0]
                            terminated_by = "error"
                            break
                        if len(target_steps) > before_len:
                            last_iter_out = target_steps[-1].outputs
                        if break_conds:
                            checks = [_evaluate_condition(c, rt)[0] for c in break_conds]
                            if (all(checks) if break_logic == "and" else any(checks)):
                                terminated_by = "break-condition"
                                break
                    loop_snapshot = {name: rt.get(f"loop.{name}") for name in loop_var_names}
                    outputs = {
                        "iterations": completed,
                        "terminatedBy": terminated_by,
                        "loop": loop_snapshot,
                        "output": last_iter_out if last_iter_out is not None else loop_snapshot,
                    }
                    process_data = {
                        "maxIterations": max_iters,
                        "completedIterations": completed,
                        "terminatedBy": terminated_by,
                        "childNodeCount": len(child_nodes),
                    }

                if step_error:
                    chosen_ports = set()
                    if error_box is not None:
                        error_box.append(step_error)
                    if propagate_error:
                        run_status = "error"
                        run_error = step_error

                _commit_node_outputs(node_id, node_type, outputs, process_data, rt)
                active_ports[node_id] = chosen_ports
                process_data["activePorts"] = sorted(chosen_ports)
                duration_ms = max(1, int((time.perf_counter() - step_t0) * 1000))
                container_step = WorkflowRunStepResult(
                    id=step_id,
                    nodeId=node_id,
                    title=title,
                    nodeType=node_type,
                    status="error" if step_error else "success",
                    startOffsetMs=start_offset_ms,
                    durationMs=duration_ms,
                    inputs=_redact(step_inputs),
                    processData=_redact(process_data),
                    outputs=_redact(outputs),
                    error=_redact_err(step_error),
                    startedAt=step_started,
                    parentStepId=parent_step_id,
                    iterationIndex=iteration_index,
                )
                target_steps[placeholder_idx] = container_step
                yield ("step_end", container_step.model_dump())
                if step_error:
                    break
                continue

            _commit_node_outputs(node_id, node_type, outputs, process_data, rt)
            if node_type == "end":
                final_outputs = dict(outputs)
            elif node_type == "answer":
                final_outputs["answer"] = outputs.get("answer", "")

            if step_error and halt_on_error:
                chosen_ports = set()
                if error_box is not None:
                    error_box.append(step_error)
                if propagate_error:
                    run_status = "error"
                    run_error = step_error

            active_ports[node_id] = chosen_ports
            process_data["activePorts"] = sorted(chosen_ports)

            duration_ms = max(1, int((time.perf_counter() - step_t0) * 1000))
            step_status = "error" if step_error else "success"

            step_rec = WorkflowRunStepResult(
                id=step_id,
                nodeId=node_id,
                title=title,
                nodeType=node_type,
                status=step_status,
                startOffsetMs=start_offset_ms,
                durationMs=duration_ms,
                tokens=step_tokens,
                usage=step_usage,
                inputs=_redact(step_inputs),
                processData=_redact(process_data),
                outputs=_redact(outputs),
                error=_redact_err(step_error),
                startedAt=step_started,
                parentStepId=parent_step_id,
                iterationIndex=iteration_index,
            )
            target_steps.append(step_rec)
            yield ("step_end", step_rec.model_dump())

            if step_error and halt_on_error:
                break

    if req.targetNodeId:
        target = [n for n in all_nodes if str(n["id"]) == req.targetNodeId]
        async for ev in _execute_node_list(target, check_activation=False):
            yield ev
    else:
        ordered_top = _topological_order(top_nodes, req.edges)
        if req.startFromNodeId:
            reachable = _reachable_from(req.startFromNodeId, req.edges)
            ordered_top = [n for n in ordered_top if str(n["id"]) in reachable]
        async for ev in _execute_node_list(ordered_top, check_activation=True):
            yield ev

    if not final_outputs and steps:
        for step in reversed(steps):
            if step.status == "success" and step.outputs:
                final_outputs = step.outputs
                break

    finished_at = utc_now_iso()
    total_ms = max(1, int((time.perf_counter() - run_t0) * 1000))
    response = WorkflowExecuteResponse(
        id=run_id,
        workflowId=req.workflowId,
        workflowName=req.workflowName,
        mode=mode,
        status=run_status,
        startedAt=started_at,
        finishedAt=finished_at,
        durationMs=total_ms,
        totalTokens=total_tokens,
        inputs=req.inputs,
        outputs=_redact(final_outputs),
        runtimeValues=_redact({k: v for k, v in runtime.items() if not k.startswith("env.")}),
        steps=steps,
        error=_redact_err(run_error),
    )
    yield ("run_end", response.model_dump())


async def execute_workflow_graph(
    req: WorkflowExecuteRequest,
    *,
    owner_id: str | None = None,
) -> WorkflowExecuteResponse:
    final_payload: dict[str, Any] | None = None
    async for event_type, payload in stream_workflow_graph(req, owner_id=owner_id):
        if event_type == "run_end":
            final_payload = payload
    assert final_payload is not None
    return WorkflowExecuteResponse.model_validate(final_payload)
