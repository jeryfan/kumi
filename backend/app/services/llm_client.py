from __future__ import annotations

import json
import os
import re
from typing import Any

import httpx


def estimate_tokens(text: str) -> int:
    clean = text.strip()
    if not clean:
        return 0
    return max(1, (len(clean) + 3) // 4)


def _usage_dict(prompt_text: str, completion_text: str) -> dict[str, int]:
    prompt_tokens = max(12, estimate_tokens(prompt_text))
    completion_tokens = max(16, estimate_tokens(completion_text))
    return {
        "promptTokens": prompt_tokens,
        "completionTokens": completion_tokens,
        "totalTokens": prompt_tokens + completion_tokens,
    }


async def _call_gemini(
    api_key: str,
    model: str,
    messages: list[dict[str, str]],
    *,
    temperature: float | None,
    top_p: float | None,
    max_tokens: int | None,
    response_format: str | None,
    timeout_seconds: float,
) -> tuple[str, dict[str, int]]:
    target_model = model if model.startswith("gemini") else "gemini-2.5-flash"
    system_parts: list[str] = []
    contents: list[dict[str, Any]] = []
    for msg in messages:
        role = msg.get("role", "user")
        text = str(msg.get("text") or "").strip()
        if not text:
            continue
        if role == "system":
            system_parts.append(text)
        else:
            contents.append(
                {
                    "role": "model" if role == "assistant" else "user",
                    "parts": [{"text": text}],
                }
            )
    if not contents:
        contents.append({"role": "user", "parts": [{"text": "Respond concisely."}]})

    gen_cfg: dict[str, Any] = {}
    if temperature is not None:
        gen_cfg["temperature"] = temperature
    if top_p is not None:
        gen_cfg["topP"] = top_p
    if max_tokens is not None:
        gen_cfg["maxOutputTokens"] = max_tokens
    if response_format == "json":
        gen_cfg["responseMimeType"] = "application/json"

    payload: dict[str, Any] = {"contents": contents}
    if system_parts:
        payload["systemInstruction"] = {"parts": [{"text": "\n\n".join(system_parts)}]}
    if gen_cfg:
        payload["generationConfig"] = gen_cfg

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{target_model}:generateContent"
    async with httpx.AsyncClient(timeout=timeout_seconds) as client:
        resp = await client.post(url, params={"key": api_key}, json=payload)
        resp.raise_for_status()
        body = resp.json()

    candidates = body.get("candidates") or []
    parts = (((candidates[0] if candidates else {}).get("content") or {}).get("parts")) or []
    text = "".join(str(p.get("text") or "") for p in parts if isinstance(p, dict)).strip()
    meta = body.get("usageMetadata") or {}
    prompt_tokens = int(meta.get("promptTokenCount") or estimate_tokens(json.dumps(messages)))
    completion_tokens = int(meta.get("candidatesTokenCount") or estimate_tokens(text))
    total_tokens = int(meta.get("totalTokenCount") or (prompt_tokens + completion_tokens))
    return text, {
        "promptTokens": prompt_tokens,
        "completionTokens": completion_tokens,
        "totalTokens": total_tokens,
    }


async def _call_openai(
    api_key: str,
    model: str,
    messages: list[dict[str, str]],
    *,
    temperature: float | None,
    top_p: float | None,
    max_tokens: int | None,
    response_format: str | None,
    timeout_seconds: float,
) -> tuple[str, dict[str, int]]:
    target_model = model if model.startswith(("gpt-", "o1", "o3", "o4")) else "gpt-4.1-mini"
    oai_messages = [
        {"role": msg.get("role", "user"), "content": str(msg.get("text") or "")}
        for msg in messages
        if str(msg.get("text") or "").strip()
    ]
    if not oai_messages:
        oai_messages = [{"role": "user", "content": "Respond concisely."}]

    payload: dict[str, Any] = {"model": target_model, "messages": oai_messages}
    if temperature is not None:
        payload["temperature"] = temperature
    if top_p is not None:
        payload["top_p"] = top_p
    if max_tokens is not None:
        payload["max_tokens"] = max_tokens
    if response_format == "json":
        payload["response_format"] = {"type": "json_object"}

    async with httpx.AsyncClient(timeout=timeout_seconds) as client:
        resp = await client.post(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            json=payload,
        )
        resp.raise_for_status()
        body = resp.json()

    choices = body.get("choices") or []
    text = str(((choices[0] if choices else {}).get("message") or {}).get("content") or "").strip()
    usage_raw = body.get("usage") or {}
    prompt_tokens = int(usage_raw.get("prompt_tokens") or estimate_tokens(json.dumps(messages)))
    completion_tokens = int(usage_raw.get("completion_tokens") or estimate_tokens(text))
    total_tokens = int(usage_raw.get("total_tokens") or (prompt_tokens + completion_tokens))
    return text, {
        "promptTokens": prompt_tokens,
        "completionTokens": completion_tokens,
        "totalTokens": total_tokens,
    }


def _structured_deterministic_synthesis(
    model: str,
    messages: list[dict[str, str]],
    context_text: str,
    response_format: str | None,
) -> str:
    system_texts = [m["text"].strip() for m in messages if m.get("role") == "system" and m.get("text", "").strip()]
    user_texts = [m["text"].strip() for m in messages if m.get("role") != "system" and m.get("text", "").strip()]
    primary_prompt = user_texts[-1] if user_texts else (system_texts[0] if system_texts else "")
    ctx_lines = [line.strip() for line in context_text.splitlines() if line.strip()]
    key_facts = [line for line in ctx_lines if not line.startswith("#")][:4]

    if response_format == "json":
        extracted_pairs: dict[str, Any] = {}
        for match in re.finditer(r"([a-zA-Z_][a-zA-Z0-9_-]{1,32})\s*[:=]\s*([^\n,;]{1,120})", primary_prompt):
            extracted_pairs[match.group(1)] = match.group(2).strip()
        return json.dumps(
            {
                "model": model,
                "summary": primary_prompt[:240],
                "contextPoints": key_facts,
                "extractedFields": extracted_pairs,
            },
            indent=2,
        )

    sections: list[str] = []
    if primary_prompt:
        first_line = primary_prompt.splitlines()[0].strip()[:220]
        sections.append(f"### Response ({model})\n\n**Request**: {first_line}")
    else:
        sections.append(f"### Response ({model})")

    if key_facts:
        bullets = "\n".join(f"- {fact[:200]}" for fact in key_facts)
        sections.append(f"**Grounded Context**\n{bullets}")

    if system_texts:
        guidance = system_texts[0].splitlines()[0].strip()[:180]
        sections.append(f"**Applied Constraints**: {guidance}")

    prompt_details = [line.strip() for line in primary_prompt.splitlines()[1:] if line.strip()][:4]
    if prompt_details:
        detail_bullets = "\n".join(f"- {line[:200]}" for line in prompt_details)
        sections.append(f"**Evaluated Inputs**\n{detail_bullets}")

    if not key_facts and not prompt_details:
        sections.append(
            "Synthesized directly from the resolved prompt inputs. Configure `GEMINI_API_KEY` or `OPENAI_API_KEY` on the server to route this step to a live external model."
        )

    return "\n\n".join(sections)


async def generate_llm_response(
    *,
    model: str,
    messages: list[dict[str, str]],
    context_text: str = "",
    temperature: float | None = None,
    top_p: float | None = None,
    max_tokens: int | None = None,
    response_format: str | None = None,
    timeout_seconds: float = 20.0,
) -> dict[str, Any]:
    effective_messages = [dict(m) for m in messages if str(m.get("text") or "").strip()]
    if context_text.strip():
        effective_messages.insert(
            0,
            {"role": "system", "text": f"Retrieved context:\n{context_text.strip()}"},
        )

    gemini_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    openai_key = (os.getenv("OPENAI_API_KEY") or "").strip()

    prefer_openai = model.startswith(("gpt-", "o1", "o3", "o4"))
    if prefer_openai and openai_key:
        text, usage = await _call_openai(
            openai_key,
            model,
            effective_messages,
            temperature=temperature,
            top_p=top_p,
            max_tokens=max_tokens,
            response_format=response_format,
            timeout_seconds=timeout_seconds,
        )
        return {"text": text, "usage": usage, "provider": "openai"}

    if gemini_key:
        text, usage = await _call_gemini(
            gemini_key,
            model,
            effective_messages,
            temperature=temperature,
            top_p=top_p,
            max_tokens=max_tokens,
            response_format=response_format,
            timeout_seconds=timeout_seconds,
        )
        return {"text": text, "usage": usage, "provider": "gemini"}

    if openai_key:
        text, usage = await _call_openai(
            openai_key,
            model,
            effective_messages,
            temperature=temperature,
            top_p=top_p,
            max_tokens=max_tokens,
            response_format=response_format,
            timeout_seconds=timeout_seconds,
        )
        return {"text": text, "usage": usage, "provider": "openai"}

    prompt_concat = "\n".join(m.get("text", "") for m in effective_messages)
    text = _structured_deterministic_synthesis(model, messages, context_text, response_format)
    return {
        "text": text,
        "usage": _usage_dict(prompt_concat, text),
        "provider": "deterministic-structured",
    }
