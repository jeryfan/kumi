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


def _parse_structured_schema(raw: str | dict[str, Any] | None) -> dict[str, Any] | None:
    if isinstance(raw, dict):
        return raw if raw else None
    if isinstance(raw, str) and raw.strip():
        try:
            loaded = json.loads(raw)
            if isinstance(loaded, dict) and loaded:
                return loaded
        except json.JSONDecodeError:
            # Why: Invalid user-authored JSON schema should gracefully fall back to plain JSON object mode rather than crashing synthesis.
            return None
    return None


def _sanitize_gemini_schema(schema: dict[str, Any]) -> dict[str, Any]:
    allowed: dict[str, Any] = {}
    if "type" in schema:
        allowed["type"] = str(schema["type"]).upper()
    if isinstance(schema.get("description"), str):
        allowed["description"] = schema["description"]
    if isinstance(schema.get("enum"), list):
        allowed["enum"] = schema["enum"]
    if isinstance(schema.get("nullable"), bool):
        allowed["nullable"] = schema["nullable"]
    if isinstance(schema.get("properties"), dict):
        allowed["properties"] = {
            str(k): _sanitize_gemini_schema(v)
            for k, v in schema["properties"].items()
            if isinstance(v, dict)
        }
    if isinstance(schema.get("required"), list):
        allowed["required"] = [str(r) for r in schema["required"]]
    if isinstance(schema.get("items"), dict):
        allowed["items"] = _sanitize_gemini_schema(schema["items"])
    return allowed


def _synthesize_schema_value(
    prop_name: str,
    prop_schema: dict[str, Any],
    *,
    model: str,
    primary_prompt: str,
    context_text: str,
    key_facts: list[str],
    extracted_pairs: dict[str, Any],
    depth: int = 0,
) -> Any:
    if depth > 4:
        return None

    low_name = prop_name.lower()
    raw_match: Any = None
    for k, v in extracted_pairs.items():
        if k.lower() == low_name:
            raw_match = v
            break

    enum_vals = prop_schema.get("enum")
    if isinstance(enum_vals, list) and enum_vals:
        combined_low = f"{primary_prompt}\n{context_text}".lower()
        if raw_match is not None:
            for ev in enum_vals:
                if str(ev).lower() == str(raw_match).lower():
                    return ev
        for ev in enum_vals:
            if str(ev).lower() in combined_low:
                return ev
        return enum_vals[0]

    ptype = str(prop_schema.get("type") or "string").lower()
    if ptype == "object":
        nested_props = prop_schema.get("properties")
        if isinstance(nested_props, dict) and nested_props:
            return {
                str(k): _synthesize_schema_value(
                    str(k),
                    v if isinstance(v, dict) else {},
                    model=model,
                    primary_prompt=primary_prompt,
                    context_text=context_text,
                    key_facts=key_facts,
                    extracted_pairs=extracted_pairs,
                    depth=depth + 1,
                )
                for k, v in nested_props.items()
            }
        return dict(extracted_pairs)

    if ptype == "array":
        if raw_match is not None:
            if isinstance(raw_match, list):
                return raw_match
            return [part.strip() for part in str(raw_match).split(",") if part.strip()]
        items_schema = prop_schema.get("items") if isinstance(prop_schema.get("items"), dict) else {}
        item_type = str(items_schema.get("type") or "string").lower()
        if item_type == "string" and key_facts:
            return key_facts[:3]
        if items_schema:
            return [
                _synthesize_schema_value(
                    f"{prop_name}_item",
                    items_schema,
                    model=model,
                    primary_prompt=primary_prompt,
                    context_text=context_text,
                    key_facts=key_facts,
                    extracted_pairs=extracted_pairs,
                    depth=depth + 1,
                )
            ]
        return key_facts[:3]

    if ptype in ("integer", "number"):
        candidate = raw_match
        if candidate is None:
            near_m = re.search(rf"(?i)\b{re.escape(prop_name)}\b[^\d\-]{{0,16}}(-?\d+(?:\.\d+)?)", primary_prompt)
            if near_m:
                candidate = near_m.group(1)
        if candidate is not None:
            num_m = re.search(r"-?\d+(?:\.\d+)?", str(candidate).replace(",", ""))
            if num_m:
                num = float(num_m.group(0))
                return int(round(num)) if ptype == "integer" else (int(num) if num.is_integer() else num)
        if any(w in low_name for w in ("confidence", "score", "ratio")):
            return 85 if ptype == "integer" else 0.85
        return 0 if ptype == "integer" else 0.0

    if ptype == "boolean":
        if raw_match is not None:
            return str(raw_match).strip().lower() in ("true", "1", "yes", "on")
        if re.search(rf"(?i)\b{re.escape(prop_name)}\b[^\n]{{0,12}}\b(false|no|disabled)\b", primary_prompt):
            return False
        return True

    # Default string synthesis grounded in prompt/context
    if raw_match is not None:
        return str(raw_match)
    if low_name == "model":
        return model
    if any(w in low_name for w in ("summary", "answer", "response", "text", "message", "reason", "explanation", "title")):
        return (primary_prompt.splitlines()[0].strip() if primary_prompt else "")[:240] or (
            key_facts[0][:240] if key_facts else f"Synthesized {prop_name} via {model}"
        )
    desc = str(prop_schema.get("description") or "").strip()
    if desc:
        return desc[:180]
    return (primary_prompt.splitlines()[0].strip()[:180] if primary_prompt else f"{prop_name}-value")


async def _call_gemini(
    api_key: str,
    model: str,
    messages: list[dict[str, str]],
    *,
    temperature: float | None,
    top_p: float | None,
    max_tokens: int | None,
    presence_penalty: float | None,
    frequency_penalty: float | None,
    stop_sequences: list[str] | None,
    response_format: str | None,
    structured_schema: dict[str, Any] | None,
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
    if presence_penalty is not None:
        gen_cfg["presencePenalty"] = presence_penalty
    if frequency_penalty is not None:
        gen_cfg["frequencyPenalty"] = frequency_penalty
    if stop_sequences:
        gen_cfg["stopSequences"] = stop_sequences
    if response_format == "json":
        gen_cfg["responseMimeType"] = "application/json"
        if structured_schema:
            sanitized = _sanitize_gemini_schema(structured_schema)
            if sanitized:
                gen_cfg["responseSchema"] = sanitized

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
    presence_penalty: float | None,
    frequency_penalty: float | None,
    stop_sequences: list[str] | None,
    response_format: str | None,
    structured_schema: dict[str, Any] | None,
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
    if presence_penalty is not None:
        payload["presence_penalty"] = presence_penalty
    if frequency_penalty is not None:
        payload["frequency_penalty"] = frequency_penalty
    if stop_sequences:
        payload["stop"] = stop_sequences
    if response_format == "json":
        if structured_schema and isinstance(structured_schema.get("properties"), dict):
            payload["response_format"] = {
                "type": "json_schema",
                "json_schema": {
                    "name": "structured_output",
                    "schema": structured_schema,
                    "strict": False,
                },
            }
        else:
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
    *,
    structured_schema: dict[str, Any] | None = None,
    stop_sequences: list[str] | None = None,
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
        if structured_schema and isinstance(structured_schema.get("properties"), dict) and structured_schema["properties"]:
            synthesized = {
                str(prop_name): _synthesize_schema_value(
                    str(prop_name),
                    prop_def if isinstance(prop_def, dict) else {},
                    model=model,
                    primary_prompt=primary_prompt,
                    context_text=context_text,
                    key_facts=key_facts,
                    extracted_pairs=extracted_pairs,
                )
                for prop_name, prop_def in structured_schema["properties"].items()
            }
            return json.dumps(synthesized, indent=2)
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

    out_text = "\n\n".join(sections)
    if stop_sequences:
        earliest = len(out_text)
        for seq in stop_sequences:
            if seq:
                idx = out_text.find(seq)
                if idx != -1 and idx < earliest:
                    earliest = idx
        if earliest < len(out_text):
            out_text = out_text[:earliest].rstrip()
    return out_text


async def generate_llm_response(
    *,
    model: str,
    messages: list[dict[str, str]],
    context_text: str = "",
    temperature: float | None = None,
    top_p: float | None = None,
    max_tokens: int | None = None,
    presence_penalty: float | None = None,
    frequency_penalty: float | None = None,
    stop_sequences: list[str] | None = None,
    response_format: str | None = None,
    structured_schema: str | dict[str, Any] | None = None,
    timeout_seconds: float = 20.0,
) -> dict[str, Any]:
    effective_messages = [dict(m) for m in messages if str(m.get("text") or "").strip()]
    if context_text.strip():
        effective_messages.insert(
            0,
            {"role": "system", "text": f"Retrieved context:\n{context_text.strip()}"},
        )

    parsed_schema = _parse_structured_schema(structured_schema) if response_format == "json" else None
    clean_stops = [str(s) for s in (stop_sequences or []) if isinstance(s, str) and s][:8] or None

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
            presence_penalty=presence_penalty,
            frequency_penalty=frequency_penalty,
            stop_sequences=clean_stops,
            response_format=response_format,
            structured_schema=parsed_schema,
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
            presence_penalty=presence_penalty,
            frequency_penalty=frequency_penalty,
            stop_sequences=clean_stops,
            response_format=response_format,
            structured_schema=parsed_schema,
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
            presence_penalty=presence_penalty,
            frequency_penalty=frequency_penalty,
            stop_sequences=clean_stops,
            response_format=response_format,
            structured_schema=parsed_schema,
            timeout_seconds=timeout_seconds,
        )
        return {"text": text, "usage": usage, "provider": "openai"}

    prompt_concat = "\n".join(m.get("text", "") for m in effective_messages)
    text = _structured_deterministic_synthesis(
        model,
        messages,
        context_text,
        response_format,
        structured_schema=parsed_schema,
        stop_sequences=clean_stops,
    )
    return {
        "text": text,
        "usage": _usage_dict(prompt_concat, text),
        "provider": "deterministic-structured",
    }
