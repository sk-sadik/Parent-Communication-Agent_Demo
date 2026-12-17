from dataclasses import asdict
from pathlib import Path
import re
from typing import Any
import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.ingestion.cleaner import clean_value
from app.ingestion.mapper import ColumnMapping, map_columns
from app.ingestion.normalizer import (
    find_identity_column,
    match_students_and_deduplicate,
    normalize_headers,
)
from app.ingestion.reader import IngestionError, read_file
from app.llm.base import LLMProvider
from app.models import AttributeDefinition, ClassRoom, Student, StudentValue, Upload
from app.seed import generate_student_telegram_id


def _save_upload_to_disk(file_bytes: bytes, filename: str) -> str:
    storage_dir = Path(settings.upload_storage_dir)
    storage_dir.mkdir(parents=True, exist_ok=True)
    safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", Path(filename or "upload").name)
    target = storage_dir / f"{uuid.uuid4().hex}_{safe_name}"
    target.write_bytes(file_bytes)
    return str(target)


def _attrs_to_dicts(attrs: list[AttributeDefinition]) -> list[dict[str, Any]]:
    return [
        {
            "id": a.id,
            "key": a.key,
            "label": a.label,
            "data_type": a.data_type,
            "aliases": list(a.aliases_json or []),
            "is_core": a.is_core,
        }
        for a in attrs
    ]


def build_preview(
    db: Session,
    teacher_id: int,
    class_id: int,
    filename: str,
    file_bytes: bytes,
    period_label: str | None = None,
    llm_provider: LLMProvider | None = None,
) -> dict[str, Any]:
    """Parse, normalize, map, clean, save file + parsed payload, and persist pending_review Upload."""
    classroom = db.scalar(
        select(ClassRoom).where(ClassRoom.id == class_id, ClassRoom.teacher_id == teacher_id)
    )
    if classroom is None:
        raise IngestionError("Class not found or access denied.")

    parsed = read_file(file_bytes, filename, llm_provider=llm_provider)
    disk_path = _save_upload_to_disk(file_bytes, filename)

    norm_headers = normalize_headers(parsed.raw_headers)
    identity = find_identity_column(norm_headers)

    students = db.scalars(select(Student).where(Student.class_id == class_id)).all()
    match_res = match_students_and_deduplicate(parsed.rows, norm_headers, identity, students)

    sample_values_by_col: dict[str, list[str]] = {col: [] for col in norm_headers}
    for row in parsed.rows:
        padded = (row + [""] * len(norm_headers))[: len(norm_headers)]
        for col, val in zip(norm_headers, padded):
            if val and val.strip():
                sample_values_by_col[col].append(val.strip())

    existing_attrs = db.scalars(
        select(AttributeDefinition).where(AttributeDefinition.teacher_id == teacher_id)
    ).all()
    attr_dicts = _attrs_to_dicts(existing_attrs)

    mappings: list[ColumnMapping] = map_columns(
        raw_headers=parsed.raw_headers,
        norm_headers=norm_headers,
        excluded_columns=identity.excluded_columns,
        sample_values_by_col=sample_values_by_col,
        existing_attributes=attr_dicts,
        llm_provider=llm_provider,
    )

    warnings = list(match_res.warnings)
    values_to_write = 0
    skipped_cells = 0
    sample_rows: list[dict[str, Any]] = []

    for m_row in match_res.matched_rows:
        cleaned_preview: dict[str, Any] = {}
        for m in mappings:
            raw_cell = m_row.values.get(m.column_key, "")
            cleaned = clean_value(
                raw_value=raw_cell,
                data_type=m.data_type,
                attr_key=m.target_attribute_key,
                col_header=m.raw_header,
                row_number=m_row.row_number,
            )
            if cleaned.warning:
                warnings.append(cleaned.warning)
            if cleaned.skip:
                skipped_cells += 1
            else:
                values_to_write += 1
                cleaned_preview[m.target_attribute_key] = cleaned.value_text

        if len(sample_rows) < 10:
            sample_rows.append(
                {
                    "row_number": m_row.row_number,
                    "student_code": m_row.student_code,
                    "full_name": m_row.full_name,
                    "values": cleaned_preview,
                }
            )

    new_attributes = [
        {
            "column_key": m.column_key,
            "key": m.target_attribute_key,
            "label": m.target_label,
            "data_type": m.data_type,
        }
        for m in mappings
        if m.status == "new"
    ]

    staged_payload = {
        "disk_path": disk_path,
        "identity": asdict(identity),
        "raw_headers": parsed.raw_headers,
        "norm_headers": norm_headers,
        "mappings": [asdict(m) for m in mappings],
        "matched_rows": [asdict(r) for r in match_res.matched_rows],
        "unmatched_rows": [asdict(r) for r in match_res.unmatched_rows],
    }

    counts = {
        "total_rows": match_res.total_data_rows,
        "matched_rows": len(match_res.matched_rows),
        "unmatched_rows": len(match_res.unmatched_rows),
        "values_to_write": values_to_write,
        "skipped_cells": skipped_cells,
        "new_attributes": len(new_attributes),
    }

    clean_period = period_label.strip() if period_label and period_label.strip() else None
    upload = Upload(
        teacher_id=teacher_id,
        class_id=class_id,
        period_label=clean_period,
        filename=filename,
        file_type=parsed.file_type,
        status="pending_review",
        summary_json={
            "counts": counts,
            "warnings": warnings,
            "new_attributes": new_attributes,
            "sample_rows": sample_rows,
            "staged": staged_payload,
        },
    )
    db.add(upload)
    db.commit()
    db.refresh(upload)

    return format_preview_response(upload)


def format_preview_response(upload: Upload) -> dict[str, Any]:
    summary = upload.summary_json or {}
    staged = summary.get("staged", {})
    return {
        "upload_id": upload.id,
        "class_id": upload.class_id,
        "period_label": upload.period_label,
        "filename": upload.filename,
        "file_type": upload.file_type,
        "status": upload.status,
        "counts": summary.get("counts", {}),
        "mappings": staged.get("mappings", []),
        "new_attributes": summary.get("new_attributes", []),
        "sample_rows": summary.get("sample_rows", []),
        "unmatched_rows": [
            {
                "row_number": r["row_number"],
                "student_code": r["student_code"],
                "full_name": r["full_name"],
                "reason": r["reason"],
            }
            for r in staged.get("unmatched_rows", [])
        ],
        "warnings": summary.get("warnings", []),
        "created_at": upload.created_at,
    }


def commit_upload(
    db: Session,
    teacher_id: int,
    upload_id: int,
    mapping_overrides: dict[str, str] | None = None,
    ignored_columns: list[str] | None = None,
    create_unmatched_rows: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Commit staged previewed rows in one DB transaction."""
    upload = db.scalar(
        select(Upload).where(Upload.id == upload_id, Upload.teacher_id == teacher_id)
    )
    if upload is None:
        raise IngestionError("Upload not found.")
    if upload.status != "pending_review":
        raise IngestionError(f"Upload cannot be committed in status '{upload.status}'.")

    summary = dict(upload.summary_json or {})
    staged = summary.get("staged")
    if not staged:
        raise IngestionError("No staged preview data available for this upload.")

    overrides = mapping_overrides or {}
    ignored = set(ignored_columns or [])

    existing_attrs = {
        a.key: a
        for a in db.scalars(
            select(AttributeDefinition).where(AttributeDefinition.teacher_id == teacher_id)
        ).all()
    }

    # Resolve final column -> AttributeDefinition
    active_columns: list[tuple[dict[str, Any], AttributeDefinition]] = []
    created_attribute_ids: list[int] = []

    for m in staged.get("mappings", []):
        col_key = m["column_key"]
        if col_key in ignored:
            continue

        override_target = overrides.get(col_key)
        target_key = override_target if override_target else m["target_attribute_key"]
        if target_key == "__ignore__":
            continue

        if target_key == "__new__":
            target_key = col_key

        attr = existing_attrs.get(target_key)
        if attr is None:
            attr = AttributeDefinition(
                teacher_id=teacher_id,
                key=target_key,
                label=m["target_label"] if target_key == m["target_attribute_key"] else target_key.replace("_", " ").title(),
                data_type=m["data_type"],
                aliases_json=[],
                is_core=False,
                created_by_upload_id=upload.id,
            )
            db.add(attr)
            db.flush()
            existing_attrs[attr.key] = attr
            created_attribute_ids.append(attr.id)

        active_columns.append((m, attr))

    # Optionally create students for selected unmatched rows
    row_targets: list[tuple[int, int, dict[str, str]]] = [
        (r["row_number"], r["student_id"], r["values"])
        for r in staged.get("matched_rows", [])
    ]

    created_student_ids: list[int] = []
    if create_unmatched_rows:
        unmatched_by_row = {r["row_number"]: r for r in staged.get("unmatched_rows", [])}
        existing_codes = {
            s.student_code.strip().upper(): s
            for s in db.scalars(select(Student).where(Student.class_id == upload.class_id)).all()
        }

        for req_item in create_unmatched_rows:
            if isinstance(req_item, int):
                row_num = req_item
                req_code = ""
                req_name = ""
            else:
                row_num = req_item.get("row_number")
                req_code = req_item.get("student_code") or ""
                req_name = req_item.get("full_name") or ""
            staged_u = unmatched_by_row.get(row_num)
            if staged_u is None:
                continue

            code = (req_code or staged_u.get("student_code") or "").strip()
            full_name = (req_name or staged_u.get("full_name") or "").strip()
            if not code:
                code = f"AUTO_{upload.id}_{row_num}"
            if not full_name:
                full_name = code

            existing_s = existing_codes.get(code.upper())
            if existing_s is None:
                student = Student(
                    class_id=upload.class_id,
                    student_code=code,
                    full_name=full_name,
                    telegram_id=generate_student_telegram_id(db, code),
                    created_by_upload_id=upload.id,
                )
                db.add(student)
                db.flush()
                existing_codes[code.upper()] = student
                created_student_ids.append(student.id)
                student_id = student.id
            else:
                student_id = existing_s.id

            row_targets.append((row_num, student_id, staged_u["values"]))

    # Insert append-only student_values
    warnings = list(summary.get("warnings", []))
    values_written = 0
    rows_written_students: set[int] = set()

    for row_num, student_id, raw_row_dict in row_targets:
        for col_meta, attr in active_columns:
            raw_val = raw_row_dict.get(col_meta["column_key"], "")
            cleaned = clean_value(
                raw_value=raw_val,
                data_type=attr.data_type,
                attr_key=attr.key,
                col_header=col_meta["raw_header"],
                row_number=row_num,
            )
            if cleaned.skip:
                continue

            db.add(
                StudentValue(
                    student_id=student_id,
                    attribute_id=attr.id,
                    period_label=upload.period_label,
                    value_text=cleaned.value_text,
                    value_number=cleaned.value_number,
                    value_date=cleaned.value_date,
                    upload_id=upload.id,
                )
            )
            values_written += 1
            rows_written_students.add(student_id)

    upload.status = "committed"
    summary["commit_result"] = {
        "rows_written": len(rows_written_students),
        "values_written": values_written,
        "attributes_created": len(created_attribute_ids),
        "created_attribute_ids": created_attribute_ids,
        "students_created": len(created_student_ids),
        "created_student_ids": created_student_ids,
    }
    summary["warnings"] = warnings
    upload.summary_json = summary
    db.commit()
    db.refresh(upload)

    return {
        "upload_id": upload.id,
        "status": upload.status,
        "rows_written": len(rows_written_students),
        "values_written": values_written,
        "attributes_created": len(created_attribute_ids),
        "students_created": len(created_student_ids),
        "warnings": warnings,
    }


def undo_upload(db: Session, teacher_id: int, upload_id: int) -> dict[str, Any]:
    """Delete upload's student_values, unreferenced attributes created by it, and unreferenced students created by it."""
    upload = db.scalar(
        select(Upload).where(Upload.id == upload_id, Upload.teacher_id == teacher_id)
    )
    if upload is None:
        raise IngestionError("Upload not found.")
    if upload.status != "committed":
        raise IngestionError(f"Only committed uploads can be undone (current status: '{upload.status}').")

    # 1. Delete all StudentValue rows from this upload
    values_to_delete = db.scalars(
        select(StudentValue).where(StudentValue.upload_id == upload.id)
    ).all()
    values_deleted = len(values_to_delete)
    for v in values_to_delete:
        db.delete(v)
    db.flush()

    # 2. Delete attributes created by this upload ONLY if no remaining StudentValues reference them
    attrs_deleted = 0
    candidate_attrs = db.scalars(
        select(AttributeDefinition).where(
            AttributeDefinition.teacher_id == teacher_id,
            AttributeDefinition.created_by_upload_id == upload.id,
        )
    ).all()
    for attr in candidate_attrs:
        remaining = db.scalar(
            select(func.count(StudentValue.id)).where(StudentValue.attribute_id == attr.id)
        )
        if not remaining:
            db.delete(attr)
            attrs_deleted += 1

    # 3. Delete students created by this upload ONLY if they have no remaining StudentValues
    students_deleted = 0
    candidate_students = db.scalars(
        select(Student).where(Student.created_by_upload_id == upload.id)
    ).all()
    for student in candidate_students:
        remaining = db.scalar(
            select(func.count(StudentValue.id)).where(StudentValue.student_id == student.id)
        )
        if not remaining:
            db.delete(student)
            students_deleted += 1

    summary = dict(upload.summary_json or {})
    summary["undo_result"] = {
        "values_deleted": values_deleted,
        "attributes_deleted": attrs_deleted,
        "students_deleted": students_deleted,
    }
    upload.status = "undone"
    upload.summary_json = summary
    db.commit()
    db.refresh(upload)

    return {
        "upload_id": upload.id,
        "status": upload.status,
        "values_deleted": values_deleted,
        "attributes_deleted": attrs_deleted,
        "students_deleted": students_deleted,
    }
