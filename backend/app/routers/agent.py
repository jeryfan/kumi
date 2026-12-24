from __future__ import annotations

import json
import os
import re
import time
from posixpath import dirname
from typing import Any

from fastapi import APIRouter, HTTPException, status

from ..auth import AuthenticatedUser, CurrentUser, OptionalUser
from ..db import FirestoreRepo, utc_now_iso
from ..schemas.workspace import (
    AiAssistantPayload,
    AiSessionPayload,
    AiToolApproveRequest,
    AiTurnRequest,
    CodeFilePayload,
    WikiPagePayload,
    WorkTaskPayload,
)
from ..services import (
    estimate_tokens,
    eval_python_expression,
    generate_llm_response,
    search_workspace_all,
)
from ..services.seed_data import builtin_ai_assistants

router = APIRouter(prefix="/api/agent", tags=["agent"])
_sessions_repo = FirestoreRepo("ai_sessions")
_assistants_repo = FirestoreRepo("ai_assistants")
_tasks_repo = FirestoreRepo("tasks")
_wiki_repo = FirestoreRepo("wiki_pages")
_code_repo = FirestoreRepo("code_files")

_DEFAULT_TOOLS = {
    "python_eval",
    "workspace_search",
    "create_artifact",
    "create_task",
    "save_wiki_page",
    "write_code_file",
}


def _parse_human_number(token: str) -> float:
    clean = token.strip().lower().replace(",", "").replace("$", "")
    mult = 1.0
    if clean.endswith("k"):
        mult = 1_000.0
        clean = clean[:-1]
    elif clean.endswith("m"):
        mult = 1_000_000.0
        clean = clean[:-1]
    elif clean.endswith("b"):
        mult = 1_000_000_000.0
        clean = clean[:-1]
    return float(clean) * mult


def _build_python_eval_snippet(prompt: str) -> str | None:
    # 1. Explicit python code fence
    fence = re.search(r"```(?:python|py)?\s*\n([\s\S]+?)```", prompt, re.IGNORECASE)
    if fence:
        return fence.group(1).strip()

    stripped = re.sub(r"^/calc\s*", "", prompt.strip(), flags=re.IGNORECASE).strip()

    # 2. Direct Python/math expression
    if re.fullmatch(r"[\d\s+\-*/%().,_eE**<>!=&|\[\]]+", stripped) and any(op in stripped for op in "+-*/%"):
        return stripped

    # 3. Growth / CAGR pattern: "from 42k to 58.5k over 4 months"
    growth_m = re.search(
        r"from\s+\$?([\d,.]+[kmbKMB]?)\s+to\s+\$?([\d,.]+[kmbKMB]?)(?:[^\d]{1,24}(\d+(?:\.\d+)?)\s*(month|months|mo|year|years|yr|quarter|quarters|period|periods))?",
        stripped,
        re.IGNORECASE,
    )
    if growth_m:
        start_v = _parse_human_number(growth_m.group(1))
        end_v = _parse_human_number(growth_m.group(2))
        periods = float(growth_m.group(3)) if growth_m.group(3) else 1.0
        unit = (growth_m.group(4) or "period").lower()
        return (
            f"start = {start_v}\n"
            f"end = {end_v}\n"
            f"periods = {periods}\n"
            "delta = end - start\n"
            "total_growth_pct = round((delta / start) * 100, 2) if start else None\n"
            "cmgr = ((end / start) ** (1 / periods) - 1) if (start > 0 and end > 0 and periods > 0) else None\n"
            "annualized_cagr_pct = round((((1 + cmgr) ** 12) - 1) * 100, 2) if (cmgr is not None and 'month' in '" + unit + "' or '" + unit + "' == 'mo') else (round(cmgr * 100, 2) if cmgr is not None else None)\n"
            "{\n"
            "    'start': start,\n"
            "    'end': end,\n"
            "    'delta': round(delta, 4),\n"
            "    'totalGrowthPct': total_growth_pct,\n"
            "    'perPeriodRatePct': round(cmgr * 100, 2) if cmgr is not None else None,\n"
            "    'annualizedCagrPct': annualized_cagr_pct,\n"
            "    'periods': periods,\n"
            "}"
        )

    # 4. Percentage of X: "15% of 48000"
    pct_m = re.search(r"([\d,.]+)\s*%\s*of\s+\$?([\d,.]+[kmbKMB]?)", stripped, re.IGNORECASE)
    if pct_m:
        pct = float(pct_m.group(1).replace(",", ""))
        base = _parse_human_number(pct_m.group(2))
        return f"round(({pct} / 100.0) * {base}, 4)"

    # 5. Extract numeric series for descriptive statistics
    nums = [_parse_human_number(m.group(0)) for m in re.finditer(r"(?<![a-zA-Z0-9_])\$?\d+(?:,\d{3})*(?:\.\d+)?[kmbKMB]?(?![a-zA-Z0-9_])", stripped)]
    if len(nums) >= 2:
        arr_lit = json.dumps(nums[:100])
        return (
            f"vals = {arr_lit}\n"
            "{\n"
            "    'count': len(vals),\n"
            "    'sum': round(sum(vals), 4),\n"
            "    'mean': round(statistics.mean(vals), 4),\n"
            "    'median': round(statistics.median(vals), 4),\n"
            "    'min': min(vals),\n"
            "    'max': max(vals),\n"
            "    'stdev': round(statistics.stdev(vals), 4) if len(vals) > 1 else 0.0,\n"
            "}"
        )

    # 6. Inline arithmetic expression embedded in sentence
    inline_expr = re.search(r"(\d+(?:\.\d+)?(?:\s*[+\-*/^%]\s*\d+(?:\.\d+)?)+)", stripped)
    if inline_expr:
        return inline_expr.group(1).replace("^", "**")

    return None


def _detect_write_proposal(prompt: str, history: list[dict[str, Any]]) -> dict[str, Any] | None:
    low = prompt.strip().lower()
    if low.startswith("/ticket") or any(
        kw in low
        for kw in (
            "create issue",
            "create a ticket",
            "create ticket",
            "create task",
            "file a bug",
            "file bug",
            "bug ticket",
            "work studio ticket",
            "draft a work studio",
            "draft work studio",
            "draft a ticket",
            "draft ticket",
            "into a work studio ticket",
            "to work studio",
        )
    ):
        clean_title = re.sub(
            r"(?i)^(?:/ticket|(?:create|draft|open|file)\s+(?:a\s+|an\s+)?(?:work\s+studio\s+)?(?:bug\s+|feature\s+|chore\s+)?(?:issue|ticket|task|bug)(?:\s+for)?|turn these action items into (?:a\s+)?work studio ticket)\s*[:\-]?\s*",
            "",
            prompt.strip(),
        ).strip()
        clean_title = re.sub(r"(?i)\s*\(requires approval\)\s*$", "", clean_title).strip()
        if len(clean_title) < 4:
            clean_title = "Follow-up engineering action item"
        title = clean_title.splitlines()[0][:140]
        issue_type = "bug" if any(w in low for w in ("bug", "fix", "broken", "error", "crash", "outage")) else ("chore" if "audit" in low or "refactor" in low else "feature")
        priority = "urgent" if any(w in low for w in ("urgent", "sev-1", "p0", "critical", "outage")) else ("high" if any(w in low for w in ("high", "p1", "important")) else "medium")
        return {
            "toolName": "create_task",
            "input": {
                "title": title,
                "description": f"Drafted from Personal AI request:\n\n> {prompt.strip()[:1200]}",
                "issueType": issue_type,
                "status": "todo",
                "priority": priority,
                "sprint": "Cycle 18",
                "estimate": 3,
                "tags": ["ai-drafted", issue_type],
            },
        }

    if any(kw in low for kw in ("save to wiki", "save this to wiki", "save to team wiki", "create wiki page", "save this draft to team wiki", "publish to wiki")):
        last_assistant = ""
        for msg in reversed(history):
            if isinstance(msg, dict) and msg.get("role") == "assistant" and msg.get("content"):
                last_assistant = str(msg["content"])
                break
        title_m = re.search(r"(?:titled|named|called)\s+['\"]([^'\"]{2,120})['\"]", prompt, re.IGNORECASE)
        title = title_m.group(1).strip() if title_m else "Draft Engineering Note"
        body = last_assistant or f"# {title}\n\n{prompt.strip()}\n"
        return {
            "toolName": "save_wiki_page",
            "input": {
                "title": title,
                "category": "Engineering",
                "tags": ["draft", "ai-assisted"],
                "content": body[:12000],
            },
        }

    if any(kw in low for kw in ("save to code studio", "write code file", "create code file")):
        path_m = re.search(r"([a-zA-Z0-9_/-]+\.(?:ts|tsx|js|py|json|md|html|css))", prompt)
        path = path_m.group(1) if path_m else "src/generated_helper.ts"
        ext = path.rsplit(".", 1)[-1].lower()
        return {
            "toolName": "write_code_file",
            "input": {
                "path": path,
                "name": path.rsplit("/", 1)[-1],
                "language": "python" if ext == "py" else ext,
                "content": f"// Created from Personal AI request: {prompt.strip()[:140]}\n",
            },
        }
    return None


def _generate_artifact(prompt: str, now_iso: str) -> dict[str, Any]:
    low = prompt.lower()
    art_id = f"art-{int(time.time() * 1000)}"

    if any(kw in low for kw in ("mermaid", "diagram", "sequence", "flowchart", "architecture chart")):
        subject = re.sub(r"(?i)^/artifact\s*", "", prompt.strip())[:80]
        if "sequence" in low:
            content = (
                "sequenceDiagram\n"
                "    participant Client as API Client\n"
                "    participant Gateway as Edge Gateway\n"
                "    participant Worker as Rollup Worker\n"
                "    participant Ledger as Billing Ledger\n\n"
                "    Client->>Gateway: POST /v1/events (Idempotency-Key)\n"
                "    Gateway-->>Client: 202 Accepted\n"
                "    Gateway->>Worker: Publish validated batch\n"
                "    Worker->>Ledger: Upsert UTC hourly rollup\n"
                "    Ledger-->>Worker: Ack & threshold status\n"
            )
            title = "Sequence Diagram"
        else:
            content = (
                "flowchart TD\n"
                "    A[Incoming Request] --> B{Authenticated & Valid?}\n"
                "    B -- No --> C[Return 401/422 Error]\n"
                "    B -- Yes --> D[Deduplicate by Idempotency Key]\n"
                "    D --> E[Aggregate UTC Usage Bucket]\n"
                "    E --> F{Threshold >= 90%?}\n"
                "    F -- Yes --> G[Dispatch Quota Webhook Alert]\n"
                "    F -- No --> H[Commit to Billing Ledger]\n"
            )
            title = "System Flow Diagram"
        return {
            "id": art_id,
            "title": f"{title}: {subject[:48]}" if subject else title,
            "kind": "mermaid",
            "language": "mermaid",
            "content": content,
            "updatedAt": now_iso,
        }

    if any(kw in low for kw in ("html", "widget", "calculator", "prototype", "landing", "ui card")):
        content = """<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Interactive Quota Estimator</title>
    <style>
      :root {
        color-scheme: light dark;
        --bg: #f8fafc;
        --card-bg: #ffffff;
        --card-border: #e2e8f0;
        --fg: #0f172a;
        --fg-muted: #475569;
        --input-bg: #ffffff;
        --input-border: #cbd5e1;
        --out-bg: #eff6ff;
        --out-border: #bfdbfe;
        --out-fg: #1d4ed8;
      }
      @media (prefers-color-scheme: dark) {
        :root:not([data-theme="light"]) {
          --bg: #0f1115;
          --card-bg: #171a21;
          --card-border: #2a303c;
          --fg: #f1f5f9;
          --fg-muted: #94a3b8;
          --input-bg: #111318;
          --input-border: #334155;
          --out-bg: #172554;
          --out-border: #1e40af;
          --out-fg: #93c5fd;
        }
      }
      :root[data-theme="dark"],
      body[data-theme="dark"] {
        color-scheme: dark;
        --bg: #0f1115;
        --card-bg: #171a21;
        --card-border: #2a303c;
        --fg: #f1f5f9;
        --fg-muted: #94a3b8;
        --input-bg: #111318;
        --input-border: #334155;
        --out-bg: #172554;
        --out-border: #1e40af;
        --out-fg: #93c5fd;
      }
      body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 24px; background: var(--bg); color: var(--fg); }
      .card { max-width: 460px; margin: 0 auto; background: var(--card-bg); border: 1px solid var(--card-border); border-radius: 12px; padding: 20px; }
      h2 { margin: 0 0 12px; font-size: 18px; color: var(--fg); }
      label { display: block; font-size: 13px; color: var(--fg-muted); margin-bottom: 12px; }
      input { width: 100%; box-sizing: border-box; margin-top: 4px; padding: 8px 10px; background: var(--input-bg); color: var(--fg); border: 1px solid var(--input-border); border-radius: 8px; }
      .out { margin-top: 14px; padding: 12px; background: var(--out-bg); border: 1px solid var(--out-border); border-radius: 8px; font-weight: 600; color: var(--out-fg); }
    </style>
  </head>
  <body>
    <div class="card">
      <h2>Metered Overage Estimator</h2>
      <label>Monthly Events <input id="ev" type="number" value="650000" step="25000" /></label>
      <label>Included Quota <input id="inc" type="number" value="500000" step="25000" /></label>
      <div class="out" id="out"></div>
    </div>
    <script>
      const ev = document.getElementById('ev'), inc = document.getElementById('inc'), out = document.getElementById('out');
      function update() {
        const over = Math.max(0, Number(ev.value) - Number(inc.value));
        const cost = Math.ceil(over / 10000) * 3.2;
        out.textContent = `Overage: ${over.toLocaleString()} events · Est. $${cost.toFixed(2)}/mo`;
      }
      ev.addEventListener('input', update); inc.addEventListener('input', update); update();
    </script>
  </body>
</html>
"""
        return {
            "id": art_id,
            "title": "Interactive Overage Estimator",
            "kind": "html",
            "language": "html",
            "content": content,
            "updatedAt": now_iso,
        }

    if "csv" in low or "spreadsheet" in low or "table data" in low:
        content = (
            "month,mrr_usd,active_orgs,net_retention_pct,p99_ingest_ms\n"
            "2026-07,42000,118,108.4,44\n"
            "2026-08,46800,131,111.2,41\n"
            "2026-09,51900,144,113.0,39\n"
            "2026-10,58500,159,114.6,37\n"
        )
        return {
            "id": art_id,
            "title": "Beacon Monthly Growth Metrics (CSV)",
            "kind": "csv",
            "language": "csv",
            "content": content,
            "updatedAt": now_iso,
        }

    if any(kw in low for kw in ("python", "script", ".py")):
        content = (
            "from dataclasses import dataclass\n\n"
            "@dataclass(frozen=True)\n"
            "class UsageTier:\n"
            "    name: str\n"
            "    included_events: int\n"
            "    base_usd: float\n"
            "    overage_per_10k: float\n\n"
            "def estimate_cost(events: int, tier: UsageTier) -> float:\n"
            "    overage = max(0, events - tier.included_events)\n"
            "    blocks = (overage + 9_999) // 10_000\n"
            "    return round(tier.base_usd + blocks * tier.overage_per_10k, 2)\n"
        )
        return {
            "id": art_id,
            "title": "usage_estimator.py",
            "kind": "code",
            "language": "python",
            "content": content,
            "updatedAt": now_iso,
        }

    if any(kw in low for kw in ("typescript", " ts ", "code snippet", "function", "utility")):
        content = (
            "export interface QuotaAlert {\n"
            "  readonly orgId: string\n"
            "  readonly thresholdPct: 75 | 90 | 100\n"
            "  readonly currentEvents: number\n"
            "  readonly quotaEvents: number\n"
            "}\n\n"
            "export function evaluateQuotaAlert(orgId: string, current: number, quota: number): QuotaAlert | null {\n"
            "  if (quota <= 0) return null\n"
            "  const pct = (current / quota) * 100\n"
            "  const thresholdPct = pct >= 100 ? 100 : pct >= 90 ? 90 : pct >= 75 ? 75 : null\n"
            "  return thresholdPct ? { orgId, thresholdPct, currentEvents: current, quotaEvents: quota } : null\n"
            "}\n"
        )
        return {
            "id": art_id,
            "title": "quotaAlert.ts",
            "kind": "code",
            "language": "typescript",
            "content": content,
            "updatedAt": now_iso,
        }

    topic = re.sub(r"(?i)^/artifact\s*", "", prompt.strip())[:100] or "Technical Specification"
    content = (
        f"# {topic}\n\n"
        "## Overview\n"
        f"Structured design brief prepared for: **{topic}**.\n\n"
        "## Requirements\n"
        "- Explicit validation and idempotent state transitions\n"
        "- Observable latency metrics and actionable error states\n"
        "- Backward-compatible persistence schema\n\n"
        "## Rollout Checklist\n"
        "- [ ] Review contract with engineering & product leads\n"
        "- [ ] Verify edge-case unit tests\n"
        "- [ ] Deploy behind 10% canary before full promotion\n"
    )
    return {
        "id": art_id,
        "title": topic[:64],
        "kind": "markdown",
        "language": "markdown",
        "content": content,
        "updatedAt": now_iso,
    }


def _next_eng_identifier(existing_tasks: list[dict[str, Any]]) -> str:
    max_num = 200
    for task in existing_tasks:
        ident = str(task.get("identifier") or "")
        m = re.match(r"^ENG-(\d+)$", ident)
        if m:
            max_num = max(max_num, int(m.group(1)))
    return f"ENG-{max_num + 1}"


@router.get("/sessions")
def list_sessions(user: AuthenticatedUser = CurrentUser) -> list[dict[str, Any]]:
    sessions = _sessions_repo.list_by_owner(user.uid, limit=80)
    sessions.sort(key=lambda s: (not bool(s.get("pinned")), str(s.get("updatedAt") or "")), reverse=False)
    # Keep pinned first, newest first within each group
    pinned = [s for s in sessions if s.get("pinned")]
    regular = [s for s in sessions if not s.get("pinned")]
    pinned.sort(key=lambda s: str(s.get("updatedAt") or ""), reverse=True)
    regular.sort(key=lambda s: str(s.get("updatedAt") or ""), reverse=True)
    return pinned + regular


@router.put("/sessions/{session_id}")
def save_session(
    session_id: str,
    payload: AiSessionPayload,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    data = payload.model_dump(exclude_none=True)
    data["updatedAt"] = utc_now_iso()
    return _sessions_repo.upsert_owned(session_id, user.uid, data)


@router.delete("/sessions/{session_id}")
def delete_session(session_id: str, user: AuthenticatedUser = CurrentUser) -> dict[str, bool]:
    _sessions_repo.delete_owned(session_id, user.uid)
    return {"deleted": True}


@router.get("/assistants")
def list_assistants(user: AuthenticatedUser = CurrentUser) -> list[dict[str, Any]]:
    custom = _assistants_repo.list_by_owner(user.uid, limit=50)
    custom_ids = {str(a.get("id")) for a in custom}
    merged = [a for a in builtin_ai_assistants() if a["id"] not in custom_ids] + custom
    return merged


@router.put("/assistants/{assistant_id}")
def save_assistant(
    assistant_id: str,
    payload: AiAssistantPayload,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    data = payload.model_dump(exclude_none=True)
    data["updatedAt"] = utc_now_iso()
    return _assistants_repo.upsert_owned(assistant_id, user.uid, data)


@router.delete("/assistants/{assistant_id}")
def delete_assistant(assistant_id: str, user: AuthenticatedUser = CurrentUser) -> dict[str, bool]:
    _assistants_repo.delete_owned(assistant_id, user.uid)
    return {"deleted": True}


@router.post("/respond")
async def respond_turn(
    req: AiTurnRequest,
    user: AuthenticatedUser | None = OptionalUser,
) -> dict[str, Any]:
    turn_t0 = time.perf_counter()
    now_iso = utc_now_iso()
    now_ms = int(time.time() * 1000)
    root_span_id = f"span-root-{now_ms}"

    prompt = req.prompt.strip()
    low = prompt.lower()
    enabled_tools = set(req.enabledTools) if req.enabledTools is not None else set(_DEFAULT_TOOLS)
    owner_id = user.uid if user else None

    traces: list[dict[str, Any]] = []
    tool_calls: list[dict[str, Any]] = []
    citations: list[dict[str, Any]] = []
    artifacts: list[dict[str, Any]] = []
    parts: list[dict[str, Any]] = []
    tool_summaries: list[str] = []
    reasoning_notes: list[str] = []

    # 1. Check write-action human-in-the-loop proposal
    proposal = _detect_write_proposal(prompt, req.history)
    if proposal and proposal["toolName"] in enabled_tools:
        span_start = int((time.perf_counter() - turn_t0) * 1000)
        tc_id = f"tc-{now_ms}-approve"
        tool_call = {
            "id": tc_id,
            "name": proposal["toolName"],
            "status": "awaiting-approval",
            "input": proposal["input"],
        }
        tool_calls.append(tool_call)
        parts.append({"type": "tool-call", **tool_call})
        span_dur = max(1, int((time.perf_counter() - turn_t0) * 1000) - span_start)
        traces.append(
            {
                "id": f"span-approval-{now_ms}",
                "parentId": root_span_id,
                "name": f"tool.propose ({proposal['toolName']})",
                "kind": "tool",
                "status": "ok",
                "startMs": span_start,
                "durationMs": span_dur,
                "input": proposal["input"],
                "output": {
                    "toolCallId": tc_id,
                    "toolName": proposal["toolName"],
                    "status": "awaiting-approval",
                },
                "metadata": {"toolName": proposal["toolName"], "awaitingApproval": True},
            }
        )
        reasoning_notes.append(f"Prepared `{proposal['toolName']}` payload and paused for explicit user approval.")

    # 2. Check python_eval tool
    wants_calc = (
        low.startswith("/calc")
        or bool(re.search(r"```(?:python|py)\b", prompt, re.IGNORECASE))
        or any(kw in low for kw in ("calculate", "compute", "cagr", "growth", "average", "mean", "median", "stdev", "sum of", "percent", "mrr", "arr", "formula", "python_eval"))
        or bool(re.fullmatch(r"[\d\s+\-*/%().,]+", prompt) and any(op in prompt for op in "+-*/%"))
    )
    if wants_calc and "python_eval" in enabled_tools:
        snippet = _build_python_eval_snippet(prompt)
        if snippet:
            t_start = time.perf_counter()
            offset_ms = int((t_start - turn_t0) * 1000)
            eval_res = await eval_python_expression(snippet)
            dur_ms = max(1, int((time.perf_counter() - t_start) * 1000))
            tc_id = f"tc-{now_ms}-py"
            ok = bool(eval_res.get("ok"))
            output_payload = (
                {"result": eval_res.get("result"), "stdout": eval_res.get("stdout", "")}
                if ok
                else {"error": eval_res.get("error", "Evaluation failed.")}
            )
            tc = {
                "id": tc_id,
                "name": "python_eval",
                "status": "completed" if ok else "error",
                "input": {"code": snippet},
                "output": output_payload,
                "durationMs": dur_ms,
            }
            tool_calls.append(tc)
            parts.append({"type": "tool-call", **tc})
            py_span: dict[str, Any] = {
                "id": f"span-py-{now_ms}",
                "parentId": root_span_id,
                "name": "tool.python_eval",
                "kind": "tool",
                "status": "ok" if ok else "error",
                "startMs": offset_ms,
                "durationMs": dur_ms,
                "input": {"code": snippet},
                "output": output_payload,
                "metadata": {"exitCode": eval_res.get("exitCode", 0)},
            }
            if not ok:
                py_span["errorMessage"] = str(eval_res.get("error") or "Evaluation failed.")
            traces.append(py_span)
            if ok:
                formatted_val = json.dumps(eval_res.get("result"), indent=2) if isinstance(eval_res.get("result"), (dict, list)) else str(eval_res.get("result"))
                tool_summaries.append(f"### Calculation Result (`python_eval`)\n\n```json\n{formatted_val}\n```")
                if eval_res.get("stdout"):
                    tool_summaries.append(f"**Stdout**\n```\n{str(eval_res['stdout']).strip()}\n```")
                reasoning_notes.append(f"Executed isolated Python calculation in {dur_ms}ms.")
            else:
                tool_summaries.append(f"### Calculation Error (`python_eval`)\n\n`{eval_res.get('error')}`")
                reasoning_notes.append(f"Python evaluation returned an explicit error: {eval_res.get('error')}.")

    # 3. Check workspace_search tool
    wants_search = (
        low.startswith("/search")
        or bool(req.references)
        or any(
            kw in low
            for kw in (
                "search", "find", "wiki", "runbook", "architecture", "pricing", "tier",
                "stripe", "webhook", "eng-", "issue", "task", "code", "file", "migration",
                "incident", "playbook", "cycle 18", "saml", "rollup", "csv",
            )
        )
    )
    if wants_search and "workspace_search" in enabled_tools:
        search_query = re.sub(r"(?i)^/search\s*", "", prompt).strip()
        if req.references:
            search_query = f"{search_query} {' '.join(req.references)}".strip()
        t_start = time.perf_counter()
        offset_ms = int((t_start - turn_t0) * 1000)
        hits = search_workspace_all(
            query=search_query,
            owner_id=owner_id,
            workspace_context=req.workspaceContext,
            limit=6,
        )
        dur_ms = max(1, int((time.perf_counter() - t_start) * 1000))
        citations.extend(hits)
        search_input = {"query": search_query, "scope": "wiki_pages, code_files, tasks"}
        search_output = {"matchCount": len(hits), "matches": hits}
        tc = {
            "id": f"tc-{now_ms}-search",
            "name": "workspace_search",
            "status": "completed",
            "input": search_input,
            "output": search_output,
            "durationMs": dur_ms,
        }
        tool_calls.append(tc)
        parts.append({"type": "tool-call", **tc})
        traces.append(
            {
                "id": f"span-search-{now_ms}",
                "parentId": root_span_id,
                "name": "tool.workspace_search",
                "kind": "retrieval",
                "status": "ok",
                "startMs": offset_ms,
                "durationMs": dur_ms,
                "input": {**search_input, "references": list(req.references)},
                "output": search_output,
                "metadata": {"query": search_query[:120], "matchCount": len(hits)},
            }
        )
        if hits:
            lines = [f"- **{h['title']}** (`{h['sourceType']}` · score {h['score']:.2f}): {h['snippet']}" for h in hits[:5]]
            tool_summaries.append("### Workspace Matches (`workspace_search`)\n\n" + "\n".join(lines))
            reasoning_notes.append(f"Retrieved {len(hits)} relevant matches across wiki pages, code files, and issues in {dur_ms}ms.")
        else:
            tool_summaries.append(f"### Workspace Search\n\nNo matches found for `{search_query[:80]}` across your wiki, code files, or issues.")
            reasoning_notes.append(f"Searched workspace in {dur_ms}ms with 0 matches.")

    # 4. Check create_artifact tool
    wants_artifact = (
        low.startswith("/artifact")
        or any(
            kw in low
            for kw in (
                "diagram", "mermaid", "flowchart", "sequence diagram", "artifact",
                "html widget", "prototype", "csv table", "draft a spec", "write a spec",
                "write an rfc", "draft prd", "generate code", "write a typescript", "write a python",
            )
        )
    )
    if wants_artifact and "create_artifact" in enabled_tools:
        t_start = time.perf_counter()
        offset_ms = int((t_start - turn_t0) * 1000)
        artifact = _generate_artifact(prompt, now_iso)
        dur_ms = max(1, int((time.perf_counter() - t_start) * 1000))
        artifacts.append(artifact)
        art_input = {"kind": artifact["kind"], "title": artifact["title"]}
        art_output = {"artifactId": artifact["id"], "kind": artifact["kind"], "language": artifact["language"]}
        tc = {
            "id": f"tc-{now_ms}-art",
            "name": "create_artifact",
            "status": "completed",
            "input": art_input,
            "output": art_output,
            "durationMs": dur_ms,
        }
        tool_calls.append(tc)
        parts.append({"type": "tool-call", **tc})
        traces.append(
            {
                "id": f"span-art-{now_ms}",
                "parentId": root_span_id,
                "name": f"tool.create_artifact ({artifact['kind']})",
                "kind": "tool",
                "status": "ok",
                "startMs": offset_ms,
                "durationMs": dur_ms,
                "input": {**art_input, "prompt": prompt[:300]},
                "output": {**art_output, "title": artifact["title"], "contentLength": len(artifact["content"])},
                "metadata": {"artifactId": artifact["id"], "kind": artifact["kind"]},
            }
        )
        tool_summaries.append(f"### Generated Artifact: **{artifact['title']}** (`{artifact['kind']}`)\n\nOpened in the Artifact Studio pane for live preview, editing, or saving to Team Wiki / Code Studio.")
        reasoning_notes.append(f"Generated `{artifact['kind']}` artifact '{artifact['title']}' in {dur_ms}ms.")

    # 5. Synthesis (external LLM if key configured, otherwise honest structured tool synthesis)
    synth_t0 = time.perf_counter()
    synth_offset = int((synth_t0 - turn_t0) * 1000)
    has_external_llm = bool((os.getenv("GEMINI_API_KEY") or "").strip() or (os.getenv("OPENAI_API_KEY") or "").strip())

    if has_external_llm:
        sys_msg = req.systemPrompt or f"You are a helpful Beacon workspace assistant ({req.mode} mode). Ground answers in provided tool outputs."
        llm_messages = [{"role": "system", "text": sys_msg}]
        for turn in req.history[-6:]:
            if isinstance(turn, dict) and turn.get("role") in ("user", "assistant") and turn.get("content"):
                llm_messages.append({"role": str(turn["role"]), "text": str(turn["content"])[:1200]})
        llm_messages.append({"role": "user", "text": prompt})
        llm_res = await generate_llm_response(
            model=req.model,
            messages=llm_messages,
            context_text="\n\n".join(tool_summaries),
        )
        reply = llm_res["text"]
        usage = llm_res["usage"]
        provider = llm_res["provider"]
    else:
        if tool_summaries or proposal:
            sections: list[str] = []
            if proposal:
                sections.append(
                    f"I prepared a **`{proposal['toolName']}`** action and paused for your approval before modifying workspace data. Review the payload below and click **Approve** to persist it."
                )
            sections.extend(tool_summaries)
            reply = "\n\n".join(sections)
        else:
            reply = (
                f"Received your request in **{req.mode}** mode (`{req.model}`):\n\n"
                f"> {prompt[:240]}\n\n"
                "Try invoking live server tools directly:\n"
                "- `/calc` — run real Python math, MRR/CAGR growth, or statistics (`python_eval`)\n"
                "- `/search` — query your real Team Wiki pages, Code Studio files, and Work Studio issues (`workspace_search`)\n"
                "- `/artifact` — generate a live Mermaid diagram, HTML widget, CSV table, or code artifact (`create_artifact`)\n"
                "- `/ticket` — draft and approve a persisted Work Studio issue (`create_task`)"
            )
        prompt_tokens = max(16, estimate_tokens(prompt))
        completion_tokens = max(24, estimate_tokens(reply))
        usage = {
            "promptTokens": prompt_tokens,
            "completionTokens": completion_tokens,
            "totalTokens": prompt_tokens + completion_tokens,
        }
        provider = "server-tool-orchestrator"

    synth_dur = max(1, int((time.perf_counter() - synth_t0) * 1000))
    tokens = int(usage["totalTokens"])
    traces.append(
        {
            "id": f"span-synth-{now_ms}",
            "parentId": root_span_id,
            "name": f"assistant.synthesize ({req.model})",
            "kind": "llm",
            "status": "ok",
            "startMs": synth_offset,
            "durationMs": synth_dur,
            "tokens": tokens,
            "input": {
                "model": req.model,
                "mode": req.mode,
                "prompt": prompt[:1000],
                "historyTurns": len(req.history),
                "toolSummaryCount": len(tool_summaries),
            },
            "output": {
                "reply": reply[:2000],
                "provider": provider,
                "usage": usage,
            },
            "metadata": {"provider": provider},
        }
    )

    total_dur = max(1, int((time.perf_counter() - turn_t0) * 1000))
    root_span = {
        "id": root_span_id,
        "name": f"assistant.turn ({req.mode})",
        "kind": "agent",
        "status": "ok",
        "startMs": 0,
        "durationMs": total_dur,
        "tokens": tokens,
        "costUsd": round(tokens * 0.000003, 6),
        "input": {
            "prompt": prompt[:1000],
            "mode": req.mode,
            "model": req.model,
            "enabledTools": sorted(enabled_tools),
            "references": list(req.references),
        },
        "output": {
            "reply": reply[:2000],
            "toolCalls": [tc["name"] for tc in tool_calls],
            "citationCount": len(citations),
            "artifactIds": [a["id"] for a in artifacts],
            "usage": usage,
        },
        "metadata": {"toolsInvoked": [tc["name"] for tc in tool_calls], "provider": provider},
    }
    all_traces = [root_span, *traces]
    reasoning_text = " ".join(reasoning_notes) or f"Processed turn via {provider} in {total_dur}ms."
    parts.insert(0, {"type": "reasoning", "text": reasoning_text})
    parts.append({"type": "text", "text": reply})

    return {
        "id": f"msg-{now_ms}",
        "role": "assistant",
        "content": reply,
        "reasoning": reasoning_text,
        "parts": parts,
        "toolCalls": tool_calls,
        "citations": citations,
        "artifacts": artifacts,
        "model": req.model,
        "tokens": tokens,
        "usage": usage,
        "createdAt": now_iso,
        "traces": all_traces,
    }


@router.post("/tools/approve")
def approve_tool_call(
    req: AiToolApproveRequest,
    user: AuthenticatedUser = CurrentUser,
) -> dict[str, Any]:
    t0 = time.perf_counter()
    now_iso = utc_now_iso()
    now_ms = int(time.time() * 1000)
    parent_span_id = req.parentSpanId
    if not parent_span_id:
        tc_match = re.match(r"^tc-(\d+)-approve$", req.toolCallId)
        if tc_match:
            parent_span_id = f"span-root-{tc_match.group(1)}"

    if not req.approved:
        dur_ms = max(1, int((time.perf_counter() - t0) * 1000))
        reject_out = {"rejected": True, "toolCallId": req.toolCallId, "toolName": req.toolName}
        return {
            "toolCallId": req.toolCallId,
            "toolName": req.toolName,
            "status": "rejected",
            "output": {"rejected": True},
            "trace": {
                "id": f"span-approve-{now_ms}",
                "parentId": parent_span_id,
                "name": f"tool.rejected ({req.toolName})",
                "kind": "tool",
                "status": "ok",
                "startMs": 0,
                "durationMs": dur_ms,
                "input": req.input,
                "output": reject_out,
                "metadata": {"toolCallId": req.toolCallId, "toolName": req.toolName, "rejected": True},
            },
        }

    payload_in = req.input
    author_name = (user.name or (user.email.split("@")[0] if user.email else "You")).strip() or "You"

    if req.toolName == "create_task":
        existing = _tasks_repo.list_by_owner(user.uid, limit=200)
        identifier = str(payload_in.get("identifier") or _next_eng_identifier(existing))
        task_id = str(payload_in.get("id") or identifier.lower())
        validated = WorkTaskPayload(
            id=task_id,
            identifier=identifier,
            title=str(payload_in.get("title") or "Untitled issue")[:200],
            description=str(payload_in.get("description") or "")[:4000],
            issueType=payload_in.get("issueType") if payload_in.get("issueType") in ("feature", "bug", "chore") else "feature",
            status=payload_in.get("status") if payload_in.get("status") in ("backlog", "todo", "in-progress", "review", "done") else "todo",
            priority=payload_in.get("priority") if payload_in.get("priority") in ("urgent", "high", "medium", "low") else "medium",
            assignee=str(payload_in.get("assignee") or author_name)[:80],
            sprint=str(payload_in.get("sprint") or "Cycle 18")[:64],
            estimate=float(payload_in.get("estimate") or 3),
            dueDate=payload_in.get("dueDate"),
            order=float(payload_in.get("order") or (len(existing) + 1) * 100),
            tags=[str(t) for t in (payload_in.get("tags") or [])][:20],
        )
        data = validated.model_dump(exclude_none=True)
        data["updatedAt"] = now_iso
        record = _tasks_repo.upsert_owned(task_id, user.uid, data)
        target_app = "workstudio"

    elif req.toolName == "save_wiki_page":
        title = str(payload_in.get("title") or "Untitled Page")[:160]
        slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:48] or "page"
        page_id = str(payload_in.get("id") or f"wiki-{slug}-{now_ms % 100000}")
        content = str(payload_in.get("content") or f"# {title}\n")
        validated_page = WikiPagePayload(
            id=page_id,
            parentId=payload_in.get("parentId"),
            order=float(payload_in.get("order") or 100),
            title=title,
            icon=payload_in.get("icon") or "file-text",
            category=str(payload_in.get("category") or "Engineering")[:64],
            tags=[str(t) for t in (payload_in.get("tags") or [])][:20],
            content=content[:200000],
            starred=bool(payload_in.get("starred", False)),
            updatedBy=author_name,
        )
        data = validated_page.model_dump(exclude_none=True)
        data["revisions"] = [
            {
                "id": f"rev-{now_ms}",
                "summary": "Created via Personal AI",
                "content": content[:200000],
                "savedBy": author_name,
                "savedAt": now_iso,
            }
        ]
        data["updatedAt"] = now_iso
        record = _wiki_repo.upsert_owned(page_id, user.uid, data)
        target_app = "docs"

    elif req.toolName == "write_code_file":
        path = str(payload_in.get("path") or f"src/snippet_{now_ms % 10000}.ts").strip("/")
        name = str(payload_in.get("name") or path.rsplit("/", 1)[-1])
        file_id = str(payload_in.get("id") or re.sub(r"[^a-z0-9]+", "-", path.lower()).strip("-")[:64] or f"file-{now_ms}")
        folder = dirname(path)
        validated_file = CodeFilePayload(
            id=file_id,
            path=path[:240],
            name=name[:120],
            folder="" if folder in ("", ".") else folder,
            language=str(payload_in.get("language") or (name.rsplit(".", 1)[-1] if "." in name else "ts"))[:32],
            content=str(payload_in.get("content") or "")[:200000],
            isEntry=bool(payload_in.get("isEntry", False)),
        )
        data = validated_file.model_dump(exclude_none=True)
        data["updatedAt"] = now_iso
        record = _code_repo.upsert_owned(file_id, user.uid, data)
        target_app = "ide"
    else:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Unsupported tool '{req.toolName}'.")

    dur_ms = max(1, int((time.perf_counter() - t0) * 1000))
    exec_output = {"createdId": record["id"], "targetApp": target_app, "record": record}
    return {
        "toolCallId": req.toolCallId,
        "toolName": req.toolName,
        "status": "completed",
        "targetApp": target_app,
        "record": record,
        "output": exec_output,
        "trace": {
            "id": f"span-exec-{now_ms}",
            "parentId": parent_span_id,
            "name": f"tool.execute ({req.toolName})",
            "kind": "tool",
            "status": "ok",
            "startMs": 0,
            "durationMs": dur_ms,
            "input": payload_in,
            "output": exec_output,
            "metadata": {"toolCallId": req.toolCallId, "createdId": record["id"], "targetApp": target_app},
        },
    }
