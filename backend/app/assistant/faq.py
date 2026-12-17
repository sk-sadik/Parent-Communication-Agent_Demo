import json
from pathlib import Path
import re
from typing import Any

from rapidfuzz import fuzz

FAQ_PATH = Path(__file__).resolve().parent / "faq.json"
FAQ_THRESHOLD = 80.0


def _normalize_text(text: str) -> str:
    return re.sub(r"[^a-z0-9\s]+", " ", text.lower()).strip()


def load_faq() -> list[dict[str, Any]]:
    raw = json.loads(FAQ_PATH.read_text(encoding="utf-8"))
    return list(raw)


FAQ_ENTRIES: list[dict[str, Any]] = load_faq()


def get_faq_by_id(faq_id: int) -> dict[str, Any] | None:
    for entry in FAQ_ENTRIES:
        if entry["id"] == faq_id:
            return entry
    return None


def get_faq_grouped() -> list[dict[str, Any]]:
    groups: dict[str, list[dict[str, Any]]] = {}
    for entry in FAQ_ENTRIES:
        groups.setdefault(entry["category"], []).append(entry)
    return [{"category": cat, "items": items} for cat, items in groups.items()]


def get_offline_suggestions(
    limit: int = 5,
    allowed_ids: set[int] | None = None,
) -> list[dict[str, Any]]:
    picks = [1, 4, 5, 13, 14, 15, 9, 10]
    by_id = {
        e["id"]: e
        for e in FAQ_ENTRIES
        if allowed_ids is None or e["id"] in allowed_ids
    }
    out = [{"id": i, "question": by_id[i]["question"]} for i in picks if i in by_id]
    return out[:limit]


def match_faq(
    text: str,
    allowed_ids: set[int] | None = None,
) -> dict[str, Any] | None:
    """Match query using rapidfuzz token_set_ratio against each question and its keywords."""
    query = _normalize_text(text or "")
    if len(query) < 3:
        return None

    best_entry: dict[str, Any] | None = None
    best_score = 0.0

    for entry in FAQ_ENTRIES:
        if allowed_ids is not None and entry["id"] not in allowed_ids:
            continue
        q_norm = _normalize_text(entry["question"])
        keywords_norm = [
            _normalize_text(k) for k in (entry.get("keywords") or []) if len(_normalize_text(k).split()) >= 2
        ]
        combined_norm = _normalize_text(
            f"{entry['question']} {' '.join(entry.get('keywords') or [])}"
        )
        entry_best = max(
            [
                float(fuzz.token_set_ratio(query, q_norm)),
                float(fuzz.token_set_ratio(query, combined_norm)),
                *[float(fuzz.token_set_ratio(query, kw)) for kw in keywords_norm],
            ]
        )
        if entry_best > best_score:
            best_score = entry_best
            best_entry = entry

    if best_entry is not None and best_score >= FAQ_THRESHOLD:
        return best_entry
    return None
