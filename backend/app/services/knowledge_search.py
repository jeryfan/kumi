from __future__ import annotations

import math
import re
from collections import Counter
from typing import Any

from ..db import FirestoreRepo
from .seed_data import starter_code_files, starter_knowledge_chunks, starter_tasks

_TOKEN_RE = re.compile(r"[a-z0-9_]+")
_STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
    "have", "has", "had", "not", "but", "what", "when", "where", "how", "why",
    "can", "could", "should", "would", "into", "about", "your", "our", "their",
    "does", "did", "doing", "during", "after", "before", "over", "under", "while",
    "which", "who", "whom", "whose", "will", "just", "than", "then", "also",
}
_wiki_repo = FirestoreRepo("wiki_pages")
_code_repo = FirestoreRepo("code_files")
_task_repo = FirestoreRepo("tasks")


def _tokenize(text: str) -> list[str]:
    tokens = _TOKEN_RE.findall(text.lower())
    filtered = [tok for tok in tokens if len(tok) > 1 and tok not in _STOPWORDS]
    return filtered or tokens


def _char_trigrams(text: str) -> Counter[str]:
    norm = re.sub(r"\s+", " ", re.sub(r"[^a-z0-9\s]", " ", text.lower())).strip()
    if len(norm) < 3:
        return Counter([norm] if norm else [])
    return Counter(norm[i : i + 3] for i in range(len(norm) - 2))


def _cosine_similarity(vec_a: Counter[str], vec_b: Counter[str]) -> float:
    if not vec_a or not vec_b:
        return 0.0
    common = set(vec_a.keys()) & set(vec_b.keys())
    if not common:
        return 0.0
    dot = sum(vec_a[k] * vec_b[k] for k in common)
    norm_a = math.sqrt(sum(v * v for v in vec_a.values()))
    norm_b = math.sqrt(sum(v * v for v in vec_b.values()))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return dot / (norm_a * norm_b)


def _query_trigram_recall(query_vec: Counter[str], doc_vec: Counter[str]) -> float:
    total = sum(query_vec.values())
    if total <= 0 or not doc_vec:
        return 0.0
    matched = sum(min(cnt, doc_vec.get(gram, 0)) for gram, cnt in query_vec.items())
    return matched / total


def _chunk_markdown(page: dict[str, Any]) -> list[dict[str, Any]]:
    page_id = str(page.get("id") or "doc")
    title = str(page.get("title") or "Untitled")
    category = str(page.get("category") or "General")
    tags = [str(t) for t in (page.get("tags") or []) if t]
    content = str(page.get("content") or "")
    sections: list[tuple[str, str]] = []
    current_heading = title
    buf: list[str] = []

    for line in content.splitlines():
        if re.match(r"^#{1,3}\s+", line.strip()):
            if buf:
                sections.append((current_heading, "\n".join(buf).strip()))
                buf = []
            current_heading = line.strip().lstrip("#").strip() or title
        else:
            buf.append(line)
    if buf or not sections:
        sections.append((current_heading, "\n".join(buf).strip() or content.strip()))

    chunks: list[dict[str, Any]] = []
    for idx, (heading, body) in enumerate(sections, start=1):
        if not body and idx > 1:
            continue
        chunks.append(
            {
                "id": f"{page_id}#sec-{idx}",
                "pageId": page_id,
                "title": title,
                "section": heading,
                "category": category,
                "tags": tags,
                "text": body[:900],
                "citation": f"{title} ({category}) › {heading}" if heading != title else f"{title} ({category})",
            }
        )
    return chunks


def _score_full_text(query: str, query_tokens: set[str], chunk: dict[str, Any]) -> float:
    if not query_tokens:
        return 0.0
    title_tokens = set(_tokenize(f"{chunk['title']} {chunk.get('section', '')}"))
    tag_tokens = set(_tokenize(" ".join(chunk.get("tags") or []) + " " + str(chunk.get("category") or "")))
    body_text = str(chunk.get("text") or "")
    body_token_list = _tokenize(body_text)
    body_tokens = set(body_token_list)
    all_tokens = title_tokens | tag_tokens | body_tokens

    overlap = query_tokens & all_tokens
    if not overlap:
        return 0.0

    # Saturate denominator for longer natural-language questions so multi-keyword hits score realistically.
    denom = max(1, min(len(query_tokens), 6))
    coverage = min(1.0, len(overlap) / denom)
    title_hits = min(1.0, len(query_tokens & title_tokens) / denom)
    tag_hits = min(1.0, len(query_tokens & tag_tokens) / denom)
    tf_hits = sum(body_token_list.count(tok) for tok in overlap)
    tf_bonus = min(0.14, tf_hits * 0.02)
    phrase_bonus = 0.22 if query.strip().lower() in f"{chunk['title']} {body_text}".lower() else 0.0
    raw = coverage * 0.58 + title_hits * 0.22 + tag_hits * 0.12 + tf_bonus + phrase_bonus
    return round(min(0.99, max(0.0, raw)), 3)


def _score_vector(query: str, query_tokens: set[str], chunk: dict[str, Any]) -> float:
    q_clean = query.strip()
    if not q_clean and not query_tokens:
        return 0.0
    combined_doc = " ".join(
        [
            str(chunk.get("title") or ""),
            str(chunk.get("section") or ""),
            str(chunk.get("category") or ""),
            " ".join(str(t) for t in (chunk.get("tags") or [])),
            str(chunk.get("text") or ""),
        ]
    )
    q_tri = _char_trigrams(q_clean)
    d_tri = _char_trigrams(combined_doc)
    cos = _cosine_similarity(q_tri, d_tri)
    recall = _query_trigram_recall(q_tri, d_tri)

    doc_tokens = set(_tokenize(combined_doc))
    q_stems = {tok[:4] for tok in query_tokens if len(tok) >= 4}
    doc_stems = {tok[:4] for tok in doc_tokens if len(tok) >= 4}
    stem_denom = max(1, min(len(q_stems), 6)) if q_stems else 1
    stem_overlap = min(1.0, len(q_stems & doc_stems) / stem_denom) if q_stems else 0.0
    if stem_overlap == 0.0 and recall < 0.25:
        return round(min(0.18, cos * 0.5), 3)

    raw = recall * 0.45 + min(1.0, cos * 1.5) * 0.20 + stem_overlap * 0.35
    return round(min(0.99, max(0.0, raw)), 3)


def _score_chunk(
    query: str,
    query_tokens: set[str],
    chunk: dict[str, Any],
    retrieval_mode: str = "hybrid",
) -> float:
    mode = retrieval_mode.strip().lower()
    if mode == "full-text":
        return _score_full_text(query, query_tokens, chunk)
    if mode == "vector":
        return _score_vector(query, query_tokens, chunk)
    lexical = _score_full_text(query, query_tokens, chunk)
    semantic = _score_vector(query, query_tokens, chunk)
    if lexical == 0.0 and semantic < 0.22:
        return round(semantic * 0.5, 3)
    hybrid = lexical * 0.58 + semantic * 0.42 + (0.06 if lexical > 0.0 and semantic >= 0.3 else 0.0)
    return round(min(0.99, max(0.0, hybrid)), 3)


def _matches_dataset_filter(page: dict[str, Any], datasets: list[str]) -> bool:
    if not datasets:
        return True
    norm_targets = [d.strip().lower() for d in datasets if str(d).strip()]
    if not norm_targets or any(d in ("all", "*", "workspace-docs", "all-wiki") for d in norm_targets):
        return True
    haystack = " ".join(
        [
            str(page.get("id") or ""),
            str(page.get("category") or ""),
            str(page.get("title") or ""),
            " ".join(str(t) for t in (page.get("tags") or [])),
        ]
    ).lower()
    for target in norm_targets:
        slug_words = [w for w in re.split(r"[-_\s]+", target) if len(w) > 2]
        if target in haystack or any(w in haystack for w in slug_words):
            return True
    return False


def load_wiki_docs_for_user(owner_id: str | None) -> tuple[list[dict[str, Any]], str]:
    if owner_id:
        try:
            docs = _wiki_repo.list_by_owner(owner_id, limit=150)
            if docs:
                return docs, "firestore:wiki_pages"
        except Exception:
            # Why: Fall back cleanly to starter knowledge base when Firestore is unavailable in offline/unauthenticated runs.
            pass
    return starter_knowledge_chunks(), "beacon:starter_knowledge"


def search_knowledge_base(
    *,
    query: str,
    owner_id: str | None,
    datasets: list[str] | None = None,
    top_k: int = 3,
    score_threshold: float = 0.2,
    rerank_enabled: bool = False,
    retrieval_mode: str = "hybrid",
) -> dict[str, Any]:
    mode = retrieval_mode.strip().lower()
    if mode not in ("vector", "full-text", "hybrid"):
        mode = "hybrid"

    docs, source = load_wiki_docs_for_user(owner_id)
    ds_list = [str(d) for d in (datasets or []) if str(d).strip()]
    filtered_docs = [d for d in docs if _matches_dataset_filter(d, ds_list)]
    dataset_fallback = False
    if not filtered_docs:
        filtered_docs = docs
        dataset_fallback = bool(ds_list)

    all_chunks: list[dict[str, Any]] = []
    for doc in filtered_docs:
        all_chunks.extend(_chunk_markdown(doc))

    q_clean = query.strip()
    q_tokens = set(_tokenize(q_clean))
    scored: list[dict[str, Any]] = []
    for chunk in all_chunks:
        score = _score_chunk(q_clean, q_tokens, chunk, retrieval_mode=mode)
        if rerank_enabled and score > 0:
            # Slight precision boost when multiple distinct query tokens appear in the body directly
            body_hits = len(q_tokens & set(_tokenize(chunk["text"])))
            score = round(min(0.99, score + min(0.06, body_hits * 0.015)), 3)
        if score >= score_threshold:
            scored.append(
                {
                    "id": chunk["id"],
                    "pageId": chunk["pageId"],
                    "title": chunk["title"],
                    "section": chunk["section"],
                    "category": chunk["category"],
                    "score": score,
                    "excerpt": chunk["text"][:420],
                    "citation": chunk["citation"],
                }
            )

    scored.sort(key=lambda item: item["score"], reverse=True)
    capped = scored[: max(1, min(20, top_k))]
    citations = [
        {
            "pageId": item["pageId"],
            "title": item["title"],
            "category": item["category"],
            "section": item["section"],
            "score": item["score"],
            "citation": item["citation"],
        }
        for item in capped
    ]
    combined = "\n\n".join(f"[{item['citation']}] (score {item['score']:.2f})\n{item['excerpt']}" for item in capped)
    return {
        "result": combined,
        "chunks": capped,
        "citations": citations,
        "confidence": capped[0]["score"] if capped else 0.0,
        "top_source": capped[0]["citation"] if capped else "",
        "count": len(capped),
        "source": source,
        "retrievalMode": mode,
        "totalCandidates": len(all_chunks),
        "datasetFallback": dataset_fallback,
    }


def search_workspace_all(
    *,
    query: str,
    owner_id: str | None,
    workspace_context: dict[str, Any] | None = None,
    limit: int = 8,
) -> list[dict[str, Any]]:
    now_iso = "2026-12-24T00:00:00+00:00"
    ctx = workspace_context or {}

    wiki_docs: list[dict[str, Any]] = []
    code_docs: list[dict[str, Any]] = []
    task_docs: list[dict[str, Any]] = []

    if owner_id:
        try:
            wiki_docs = _wiki_repo.list_by_owner(owner_id, limit=120)
            code_docs = _code_repo.list_by_owner(owner_id, limit=150)
            task_docs = _task_repo.list_by_owner(owner_id, limit=150)
        except Exception:
            pass

    if isinstance(ctx.get("wikiPages"), list) and ctx["wikiPages"]:
        wiki_docs = ctx["wikiPages"]
    elif not wiki_docs:
        wiki_docs = starter_knowledge_chunks()

    if isinstance(ctx.get("codeFiles"), list) and ctx["codeFiles"]:
        code_docs = ctx["codeFiles"]
    elif not code_docs:
        code_docs = starter_code_files(now_iso)

    if isinstance(ctx.get("tasks"), list) and ctx["tasks"]:
        task_docs = ctx["tasks"]
    elif not task_docs:
        task_docs = starter_tasks(now_iso)

    q_tokens = set(_tokenize(query))
    q_low = query.strip().lower()
    hits: list[dict[str, Any]] = []

    def _clean_snippet(raw: str, max_len: int = 210) -> str:
        # Remove fenced code markers, table separator rows, heading prefixes, and task checkboxes
        lines_out: list[str] = []
        for raw_line in raw.splitlines():
            stripped = raw_line.strip()
            if not stripped or stripped.startswith("```"):
                continue
            if re.match(r"^\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$", stripped):
                continue
            stripped = re.sub(r"^#{1,6}\s+", "", stripped)
            stripped = re.sub(r"^[-*+]\s+\[[ xX]\]\s+", "", stripped)
            stripped = re.sub(r"^[-*+]\s+", "", stripped)
            stripped = re.sub(r"^\d+\.\s+", "", stripped)
            if "|" in stripped:
                cells = [c.strip() for c in stripped.strip("|").split("|") if c.strip()]
                stripped = " · ".join(cells)
            if stripped:
                lines_out.append(stripped)
        text = re.sub(r"\s+", " ", " ".join(lines_out)).replace("**", "").replace("__", "").strip()
        if len(text) <= max_len:
            return text
        cut = text[: max_len - 1]
        last_space = cut.rfind(" ")
        if last_space > max_len // 2:
            cut = cut[:last_space]
        return f"{cut.rstrip(' ,;:.')}…"

    for doc in wiki_docs:
        for chunk in _chunk_markdown(doc):
            score = _score_chunk(query, q_tokens, chunk)
            if score >= 0.15:
                hits.append(
                    {
                        "id": f"cite-wiki-{chunk['id']}",
                        "sourceType": "wiki",
                        "sourceId": chunk["pageId"],
                        "title": chunk["title"],
                        "path": f"wiki/{chunk['category']}/{chunk['title']}",
                        "snippet": _clean_snippet(chunk["text"], 210),
                        "score": score,
                    }
                )

    for cf in code_docs:
        content = str(cf.get("content") or "")
        path = str(cf.get("path") or cf.get("name") or "")
        tokens = set(_tokenize(f"{path} {content}"))
        overlap = q_tokens & tokens
        if not overlap:
            continue
        score = round(min(0.98, (len(overlap) / max(1, len(q_tokens))) * 0.78 + (0.15 if q_low in content.lower() else 0.0)), 3)
        if score < 0.15:
            continue
        snippet = ""
        matched_line = 1
        for idx, line in enumerate(content.splitlines(), start=1):
            l_low = line.lower()
            if (q_low and q_low in l_low) or any(tok in l_low for tok in overlap):
                snippet = f"L{idx}: {_clean_snippet(line, 180)}"
                matched_line = idx
                break
        hits.append(
            {
                "id": f"cite-code-{cf.get('id', path)}",
                "sourceType": "code",
                "sourceId": str(cf.get("id") or path),
                "title": str(cf.get("name") or path),
                "path": path,
                "line": matched_line,
                "snippet": snippet or _clean_snippet(content, 180),
                "score": score,
            }
        )

    for task in task_docs:
        text = f"{task.get('identifier', '')} {task.get('title', '')} {task.get('description', '')} {' '.join(task.get('tags') or [])}"
        tokens = set(_tokenize(text))
        overlap = q_tokens & tokens
        if not overlap:
            continue
        score = round(min(0.98, (len(overlap) / max(1, len(q_tokens))) * 0.8 + (0.15 if q_low in text.lower() else 0.0)), 3)
        if score < 0.15:
            continue
        hits.append(
            {
                "id": f"cite-task-{task.get('id', task.get('identifier'))}",
                "sourceType": "task",
                "sourceId": str(task.get("id") or task.get("identifier") or ""),
                "title": f"{task.get('identifier', '')}: {task.get('title', '')}",
                "path": f"tasks/{task.get('sprint', 'Backlog')}/{task.get('identifier', '')}",
                "snippet": f"[{task.get('status')} · {task.get('priority')}] {_clean_snippet(str(task.get('description') or ''), 175)}",
                "score": score,
            }
        )

    hits.sort(key=lambda h: h["score"], reverse=True)
    # Deduplicate by sourceId keeping highest score
    deduped: list[dict[str, Any]] = []
    seen: set[str] = set()
    for hit in hits:
        key = f"{hit['sourceType']}:{hit['sourceId']}"
        if key in seen:
            continue
        seen.add(key)
        deduped.append(hit)
        if len(deduped) >= limit:
            break
    return deduped
