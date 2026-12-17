from dataclasses import dataclass
from datetime import date, datetime
import re

from app.ingestion.mapper import DATE_FORMATS, SKIP_LITERALS

FORMULA_PREFIXES = ("=", "+", "-", "@")


@dataclass
class CleanedCell:
    skip: bool
    value_text: str | None = None
    value_number: float | None = None
    value_date: date | None = None
    warning: str | None = None


def _escape_formula(text: str) -> str:
    if text and text[0] in FORMULA_PREFIXES:
        return f"'{text}"
    return text


def _format_number(num: float) -> str:
    if num.is_integer():
        return str(int(num))
    return f"{num:.6f}".rstrip("0").rstrip(".")


def _parse_numeric_string(raw: str) -> float | None:
    s = raw.strip()
    s = re.sub(r"^(?:[₹$€£]|rs\.?|inr|usd)\s*", "", s, flags=re.IGNORECASE)
    s = re.sub(r"\s*(?:inr|usd|rs\.?)$", "", s, flags=re.IGNORECASE)
    s = s.rstrip("%").strip()
    s = s.replace(",", "").replace(" ", "")
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def _parse_date_string(raw: str) -> date | None:
    s = raw.strip()
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            continue
    return None


def clean_value(
    raw_value: str | None,
    data_type: str,
    attr_key: str,
    col_header: str,
    row_number: int,
) -> CleanedCell:
    """Clean one cell according to target data_type, escaping formula injection and emitting warnings."""
    s = (raw_value or "").strip()
    if s.lower() in SKIP_LITERALS:
        return CleanedCell(skip=True)

    starts_with_formula = s[0] in FORMULA_PREFIXES

    if data_type in {"percentage", "currency", "number"}:
        # Formula like =SUM(A1) should not silently parse; escape and warn
        if s.startswith(("=", "@")):
            return CleanedCell(
                skip=False,
                value_text=_escape_formula(s),
                warning=f"Row {row_number} ({col_header}): non-numeric formula value {s!r} escaped as text.",
            )

        num = _parse_numeric_string(s)
        if num is None:
            return CleanedCell(
                skip=False,
                value_text=_escape_formula(s),
                warning=f"Row {row_number} ({col_header}): could not parse {s!r} as {data_type}.",
            )

        formatted = _format_number(num)
        safe_text = _escape_formula(s if starts_with_formula else formatted)

        warning = None
        if data_type == "percentage" or attr_key == "attendance":
            if num < 0 or num > 100:
                warning = (
                    f"Row {row_number} ({col_header}): value {formatted}% is outside 0-100%."
                )
        elif data_type == "currency" or attr_key == "fees":
            if num < 0:
                warning = (
                    f"Row {row_number} ({col_header}): negative currency value {formatted}."
                )
        elif attr_key == "marks" and num < 0:
            warning = f"Row {row_number} ({col_header}): negative marks value {formatted}."

        return CleanedCell(
            skip=False,
            value_text=safe_text,
            value_number=num,
            warning=warning,
        )

    if data_type == "date":
        parsed_date = _parse_date_string(s)
        if parsed_date is None:
            return CleanedCell(
                skip=False,
                value_text=_escape_formula(s),
                warning=f"Row {row_number} ({col_header}): could not parse date {s!r}.",
            )
        return CleanedCell(
            skip=False,
            value_text=parsed_date.isoformat(),
            value_date=parsed_date,
        )

    if data_type == "boolean":
        lowered = s.lower()
        if lowered in {"true", "yes", "1"}:
            return CleanedCell(skip=False, value_text="true", value_number=1.0)
        if lowered in {"false", "no", "0"}:
            return CleanedCell(skip=False, value_text="false", value_number=0.0)
        return CleanedCell(
            skip=False,
            value_text=_escape_formula(s),
            warning=f"Row {row_number} ({col_header}): unexpected boolean value {s!r}.",
        )

    # Text (or fallback)
    return CleanedCell(skip=False, value_text=_escape_formula(s))
