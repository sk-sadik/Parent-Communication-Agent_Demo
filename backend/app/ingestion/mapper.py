from dataclasses import dataclass
from datetime import datetime
import re
from typing import Any

from rapidfuzz import fuzz

from app.ingestion.normalizer import normalize_header
from app.llm.base import LLMProvider

NON_MATCHING_MARKS_KEYS = {
    "total_marks",
    "max_marks",
    "maximum_marks",
    "out_of_marks",
    "full_marks",
}

SKIP_LITERALS = {"", "-", "na", "n/a", "none", "null"}

CURRENCY_RE = re.compile(r"^(?:[₹$€£]|rs\.?|inr|usd)\s*[-+]?\d[\d,]*(?:\.\d+)?$", re.IGNORECASE)
CURRENCY_SUFFIX_RE = re.compile(r"^[-+]?\d[\d,]*(?:\.\d+)?\s*(?:inr|usd|rs\.?)$", re.IGNORECASE)
PERCENT_RE = re.compile(r"^[-+]?\d+(?:\.\d+)?\s*%$")
NUMBER_RE = re.compile(r"^[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$")
DATE_FORMATS = (
    "%Y-%m-%d",
    "%d/%m/%Y",
    "%d-%m-%Y",
    "%m/%d/%Y",
    "%Y/%m/%d",
    "%d %b %Y",
    "%d %B %Y",
)


def _is_parseable_date(value: str) -> bool:
    s = value.strip()
    if NUMBER_RE.match(s):
        return False
    for fmt in DATE_FORMATS:
        try:
            datetime.strptime(s, fmt)
            return True
        except ValueError:
            continue
    return False


def infer_type(values: list[str]) -> str:
    """Infer attribute data_type from non-blank sample values."""
    non_blank = [v.strip() for v in values if v is not None and v.strip().lower() not in SKIP_LITERALS]
    if not non_blank:
        return "text"

    total = len(non_blank)
    pct_count = sum(1 for v in non_blank if PERCENT_RE.match(v))
    cur_count = sum(1 for v in non_blank if CURRENCY_RE.match(v) or CURRENCY_SUFFIX_RE.match(v))
    plain_num_count = sum(1 for v in non_blank if NUMBER_RE.match(v.replace(" ", "")))

    if pct_count >= 1 and (pct_count + plain_num_count) / total >= 0.7:
        return "percentage"

    if cur_count >= 1 and (cur_count + plain_num_count) / total >= 0.7:
        return "currency"

    bool_count = sum(1 for v in non_blank if v.lower() in {"true", "false", "yes", "no"})
    if bool_count == total:
        return "boolean"

    date_count = sum(1 for v in non_blank if _is_parseable_date(v))
    if date_count / total >= 0.7:
        return "date"

    if plain_num_count / total >= 0.7:
        return "number"

    return "text"


@dataclass
class ColumnMapping:
    column_key: str
    raw_header: str
    status: str  # "matched" | "suggested" | "new"
    target_attribute_key: str
    target_label: str
    data_type: str
    match_method: str  # "exact" | "alias" | "fuzzy" | "llm" | "new"
    confidence: float


def _is_total_or_max_marks(col_key: str) -> bool:
    if col_key in NON_MATCHING_MARKS_KEYS:
        return True
    return ("total" in col_key or "max" in col_key) and "marks" in col_key


def map_columns(
    raw_headers: list[str],
    norm_headers: list[str],
    excluded_columns: set[str],
    sample_values_by_col: dict[str, list[str]],
    existing_attributes: list[dict[str, Any]],
    llm_provider: LLMProvider | None = None,
) -> list[ColumnMapping]:
    """Map non-identity columns: exact -> alias -> fuzzy (>=90) -> LLM -> new."""
    by_key: dict[str, dict[str, Any]] = {a["key"]: a for a in existing_attributes}
    alias_to_attr: dict[str, dict[str, Any]] = {}
    fuzzy_candidates: list[tuple[str, dict[str, Any]]] = []

    for attr in existing_attributes:
        fuzzy_candidates.append((attr["key"], attr))
        for alias in attr.get("aliases", []) or []:
            norm_alias = normalize_header(str(alias))
            if norm_alias:
                alias_to_attr.setdefault(norm_alias, attr)
                fuzzy_candidates.append((norm_alias, attr))

    mappings: list[ColumnMapping] = []
    for raw_header, col_key in zip(raw_headers, norm_headers):
        if col_key in excluded_columns:
            continue

        # 1. Exact key match
        if col_key in by_key:
            attr = by_key[col_key]
            mappings.append(
                ColumnMapping(
                    column_key=col_key,
                    raw_header=raw_header,
                    status="matched",
                    target_attribute_key=attr["key"],
                    target_label=attr["label"],
                    data_type=attr["data_type"],
                    match_method="exact",
                    confidence=100.0,
                )
            )
            continue

        # 2. Exact normalized alias match
        if col_key in alias_to_attr:
            attr = alias_to_attr[col_key]
            mappings.append(
                ColumnMapping(
                    column_key=col_key,
                    raw_header=raw_header,
                    status="matched",
                    target_attribute_key=attr["key"],
                    target_label=attr["label"],
                    data_type=attr["data_type"],
                    match_method="alias",
                    confidence=100.0,
                )
            )
            continue

        # Explicit guard: treat "total marks" / "max marks" as NEW, never as "marks"
        block_marks_match = _is_total_or_max_marks(col_key)

        # 3. Fuzzy match (score >= 90)
        best_score = 0.0
        best_attr: dict[str, Any] | None = None
        for candidate, attr in fuzzy_candidates:
            if block_marks_match and attr["key"] == "marks":
                continue
            score = float(fuzz.token_sort_ratio(col_key, candidate))
            if score > best_score:
                best_score = score
                best_attr = attr

        if best_attr is not None and best_score >= 90.0:
            mappings.append(
                ColumnMapping(
                    column_key=col_key,
                    raw_header=raw_header,
                    status="suggested",
                    target_attribute_key=best_attr["key"],
                    target_label=best_attr["label"],
                    data_type=best_attr["data_type"],
                    match_method="fuzzy",
                    confidence=round(best_score, 1),
                )
            )
            continue

        # 4. Optional LLM suggestion
        samples = sample_values_by_col.get(col_key, [])
        if llm_provider is not None:
            suggested_key = llm_provider.suggest_column_mapping(
                column_key=col_key,
                raw_header=raw_header,
                sample_values=samples[:8],
                existing_attributes=existing_attributes,
            )
            if (
                suggested_key
                and suggested_key in by_key
                and not (block_marks_match and suggested_key == "marks")
            ):
                attr = by_key[suggested_key]
                mappings.append(
                    ColumnMapping(
                        column_key=col_key,
                        raw_header=raw_header,
                        status="suggested",
                        target_attribute_key=attr["key"],
                        target_label=attr["label"],
                        data_type=attr["data_type"],
                        match_method="llm",
                        confidence=85.0,
                    )
                )
                continue

        # 5. Otherwise NEW attribute
        inferred = infer_type(samples)
        clean_label = raw_header.strip() or col_key.replace("_", " ").title()
        mappings.append(
            ColumnMapping(
                column_key=col_key,
                raw_header=raw_header,
                status="new",
                target_attribute_key=col_key,
                target_label=clean_label,
                data_type=inferred,
                match_method="new",
                confidence=0.0,
            )
        )

    return mappings
