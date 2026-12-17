import re
from dataclasses import dataclass, field
from typing import Any

from app.ingestion.reader import IngestionError

CODE_IDENTITY_KEYS = (
    "student_code",
    "student_id",
    "roll_no",
    "roll_number",
    "admission_no",
    "admission_number",
    "reg_no",
    "registration_no",
    "code",
    "id",
)

NAME_IDENTITY_KEYS = (
    "name",
    "full_name",
    "student_name",
)


def normalize_header(raw_header: str) -> str:
    """Trim, lowercase, and replace symbols/spaces with underscores."""
    cleaned = re.sub(r"[^a-z0-9]+", "_", raw_header.strip().lower()).strip("_")
    return cleaned


def normalize_headers(raw_headers: list[str]) -> list[str]:
    """Normalize a header list into unique snake_case keys."""
    seen: dict[str, int] = {}
    result: list[str] = []
    for idx, raw in enumerate(raw_headers):
        base = normalize_header(raw) or f"column_{idx + 1}"
        count = seen.get(base, 0) + 1
        seen[base] = count
        result.append(base if count == 1 else f"{base}_{count}")
    return result


def normalize_name(name: str) -> str:
    return " ".join(name.strip().lower().split())


@dataclass
class IdentityColumns:
    identity_col: str
    identity_kind: str  # "code" or "name"
    name_col: str | None = None

    @property
    def excluded_columns(self) -> set[str]:
        cols = {self.identity_col}
        if self.name_col:
            cols.add(self.name_col)
        return cols


def find_identity_column(norm_headers: list[str]) -> IdentityColumns:
    """Find student code/roll/admission column, falling back to name column."""
    header_set = set(norm_headers)
    name_col = next((k for k in NAME_IDENTITY_KEYS if k in header_set), None)

    for key in CODE_IDENTITY_KEYS:
        if key in header_set:
            return IdentityColumns(identity_col=key, identity_kind="code", name_col=name_col)

    if name_col is not None:
        return IdentityColumns(identity_col=name_col, identity_kind="name", name_col=name_col)

    raise IngestionError(
        "No student identity column found. Include student_code, roll_no, admission_no, or name."
    )


@dataclass
class MatchedStudentRow:
    row_number: int
    student_id: int
    student_code: str
    full_name: str
    values: dict[str, str]


@dataclass
class UnmatchedRow:
    row_number: int
    student_code: str
    full_name: str
    reason: str
    values: dict[str, str]


@dataclass
class MatchResult:
    matched_rows: list[MatchedStudentRow] = field(default_factory=list)
    unmatched_rows: list[UnmatchedRow] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    total_data_rows: int = 0


def match_students_and_deduplicate(
    rows: list[list[str]],
    norm_headers: list[str],
    identity: IdentityColumns,
    existing_students: list[Any],
) -> MatchResult:
    """Match rows to existing students without guessing; duplicate student rows resolve last-row-wins with warning."""
    code_map: dict[str, Any] = {}
    name_map: dict[str, list[Any]] = {}
    for student in existing_students:
        code_map[student.student_code.strip().upper()] = student
        n_key = normalize_name(student.full_name)
        name_map.setdefault(n_key, []).append(student)

    result = MatchResult()
    matched_by_student_id: dict[int, MatchedStudentRow] = {}
    unmatched_by_key: dict[str, UnmatchedRow] = {}
    unmatched_seq = 0

    for idx, raw_row in enumerate(rows, start=1):
        padded = (raw_row + [""] * len(norm_headers))[: len(norm_headers)]
        row_dict = {norm_headers[i]: padded[i].strip() for i in range(len(norm_headers))}

        if not any(row_dict.values()):
            continue

        result.total_data_rows += 1
        raw_ident = row_dict.get(identity.identity_col, "").strip()
        raw_name = row_dict.get(identity.name_col, "").strip() if identity.name_col else ""

        matched_student = None
        reason = "not_found"

        if identity.identity_kind == "code":
            if raw_ident:
                matched_student = code_map.get(raw_ident.upper())
                if matched_student is None:
                    reason = "student_code_not_found"
            elif raw_name:
                candidates = name_map.get(normalize_name(raw_name), [])
                if len(candidates) == 1:
                    matched_student = candidates[0]
                elif len(candidates) > 1:
                    reason = "ambiguous_name"
                else:
                    reason = "name_not_found"
            else:
                reason = "missing_identity"
        else:
            if raw_ident:
                candidates = name_map.get(normalize_name(raw_ident), [])
                if len(candidates) == 1:
                    matched_student = candidates[0]
                elif len(candidates) > 1:
                    reason = "ambiguous_name"
                else:
                    reason = "name_not_found"
            else:
                reason = "missing_identity"

        if matched_student is not None:
            if matched_student.id in matched_by_student_id:
                prev = matched_by_student_id[matched_student.id]
                result.warnings.append(
                    f"Duplicate row for {matched_student.student_code} ({matched_student.full_name}): "
                    f"row {prev.row_number} replaced by row {idx} (last row wins)."
                )
            matched_by_student_id[matched_student.id] = MatchedStudentRow(
                row_number=idx,
                student_id=matched_student.id,
                student_code=matched_student.student_code,
                full_name=matched_student.full_name,
                values=row_dict,
            )
        else:
            dedup_key = ""
            if identity.identity_kind == "code" and raw_ident:
                dedup_key = f"code:{raw_ident.upper()}"
            elif raw_name or raw_ident:
                dedup_key = f"name:{normalize_name(raw_name or raw_ident)}"
            else:
                unmatched_seq += 1
                dedup_key = f"blank:{unmatched_seq}"

            if dedup_key in unmatched_by_key:
                prev_u = unmatched_by_key[dedup_key]
                label = raw_ident or raw_name or f"row {idx}"
                result.warnings.append(
                    f"Duplicate unmatched row for {label}: "
                    f"row {prev_u.row_number} replaced by row {idx} (last row wins)."
                )
            unmatched_by_key[dedup_key] = UnmatchedRow(
                row_number=idx,
                student_code=raw_ident if identity.identity_kind == "code" else "",
                full_name=raw_name or (raw_ident if identity.identity_kind == "name" else ""),
                reason=reason,
                values=row_dict,
            )

    result.matched_rows = list(matched_by_student_id.values())
    result.unmatched_rows = list(unmatched_by_key.values())
    return result
