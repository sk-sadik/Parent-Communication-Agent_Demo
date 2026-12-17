from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models import AttributeDefinition, ClassRoom, Student, StudentValue


def list_attributes(db: Session, teacher_id: int) -> dict[str, Any]:
    attrs = db.scalars(
        select(AttributeDefinition)
        .where(AttributeDefinition.teacher_id == teacher_id)
        .order_by(AttributeDefinition.is_core.desc(), AttributeDefinition.id.asc())
    ).all()
    return {
        "attributes": [
            {
                "key": a.key,
                "label": a.label,
                "data_type": a.data_type,
                "aliases": list(a.aliases_json or []),
                "is_core": a.is_core,
            }
            for a in attrs
        ]
    }


def _load_latest_values_for_students(
    db: Session,
    teacher_id: int,
    student_ids: list[int],
    period_label: str | None = None,
) -> dict[int, dict[str, dict[str, Any]]]:
    if not student_ids:
        return {}

    attrs = {
        a.id: a
        for a in db.scalars(
            select(AttributeDefinition).where(AttributeDefinition.teacher_id == teacher_id)
        ).all()
    }

    stmt = select(StudentValue).where(StudentValue.student_id.in_(student_ids))
    if period_label and period_label.strip():
        stmt = stmt.where(StudentValue.period_label == period_label.strip())
    stmt = stmt.order_by(StudentValue.id.asc())

    by_student: dict[int, dict[str, dict[str, Any]]] = {sid: {} for sid in student_ids}
    for sv in db.scalars(stmt).all():
        attr = attrs.get(sv.attribute_id)
        if attr is None:
            continue
        by_student[sv.student_id][attr.key] = {
            "label": attr.label,
            "data_type": attr.data_type,
            "value_text": sv.value_text,
            "value_number": sv.value_number,
            "value_date": sv.value_date.isoformat() if sv.value_date else None,
            "period_label": sv.period_label,
        }
    return by_student


def get_student(db: Session, teacher_id: int, identifier: str) -> dict[str, Any]:
    ident = (identifier or "").strip()
    if not ident:
        return {"error": "Identifier is required."}

    rows = db.execute(
        select(Student, ClassRoom)
        .join(ClassRoom, Student.class_id == ClassRoom.id)
        .where(
            ClassRoom.teacher_id == teacher_id,
            or_(
                Student.student_code.ilike(ident),
                Student.full_name.ilike(f"%{ident}%"),
                Student.telegram_id.ilike(ident),
            ),
        )
        .order_by(Student.student_code.asc())
    ).all()

    if not rows:
        return {"found": False, "identifier": ident, "matches": []}

    # Prefer exact code or exact full_name match if multiple substring matches
    exact = [
        (s, c)
        for s, c in rows
        if s.student_code.lower() == ident.lower()
        or s.full_name.lower() == ident.lower()
        or (s.telegram_id and s.telegram_id.lower() == ident.lower())
    ]
    if len(exact) == 1:
        rows = exact

    if len(rows) > 1:
        return {
            "found": True,
            "ambiguous": True,
            "matches": [
                {
                    "student_id": s.id,
                    "student_code": s.student_code,
                    "full_name": s.full_name,
                    "telegram_id": s.telegram_id,
                    "class_name": f"{c.name} {c.section}".strip(),
                }
                for s, c in rows[:10]
            ],
        }

    student, classroom = rows[0]
    latest_map = _load_latest_values_for_students(db, teacher_id, [student.id])
    return {
        "found": True,
        "ambiguous": False,
        "student": {
            "student_id": student.id,
            "student_code": student.student_code,
            "full_name": student.full_name,
            "telegram_id": student.telegram_id,
            "class_name": f"{classroom.name} {classroom.section}".strip(),
            "values": latest_map.get(student.id, {}),
        },
    }


def _matches_filter(entry: dict[str, Any] | None, op: str, target: Any) -> bool:
    if op == "is_missing":
        return entry is None
    if op == "is_present":
        return entry is not None
    if entry is None:
        return False

    num_val = entry.get("value_number")
    txt_val = (entry.get("value_text") or "").strip()

    if op in {"gt", "gte", "lt", "lte"}:
        if num_val is None:
            return False
        try:
            target_num = float(target)
        except (TypeError, ValueError):
            return False
        if op == "gt":
            return num_val > target_num
        if op == "gte":
            return num_val >= target_num
        if op == "lt":
            return num_val < target_num
        return num_val <= target_num

    if op == "eq":
        if num_val is not None:
            try:
                return num_val == float(target)
            except (TypeError, ValueError):
                pass
        return txt_val.lower() == str(target).strip().lower()

    if op == "neq":
        return not _matches_filter(entry, "eq", target)

    if op == "contains":
        return str(target).strip().lower() in txt_val.lower()

    return False


def query_students(
    db: Session,
    teacher_id: int,
    filters: list[dict[str, Any]] | None = None,
    sort: dict[str, str] | None = None,
    limit: int = 25,
    period_label: str | None = None,
) -> dict[str, Any]:
    attrs = db.scalars(
        select(AttributeDefinition).where(AttributeDefinition.teacher_id == teacher_id)
    ).all()
    attr_by_key = {a.key: a for a in attrs}
    stored_list = [{"key": a.key, "label": a.label, "data_type": a.data_type} for a in attrs]

    filters = filters or []
    for f in filters:
        attr_key = f.get("attribute", "")
        if attr_key not in attr_by_key:
            return {
                "error": "unknown_attribute",
                "unknown_attribute": attr_key,
                "stored_attributes": stored_list,
            }

    if sort and sort.get("attribute") not in {None, "", "student_code", "full_name"}:
        if sort["attribute"] not in attr_by_key:
            return {
                "error": "unknown_attribute",
                "unknown_attribute": sort["attribute"],
                "stored_attributes": stored_list,
            }

    rows = db.execute(
        select(Student, ClassRoom)
        .join(ClassRoom, Student.class_id == ClassRoom.id)
        .where(ClassRoom.teacher_id == teacher_id)
        .order_by(Student.student_code.asc())
    ).all()

    student_ids = [s.id for s, _ in rows]
    latest_by_student = _load_latest_values_for_students(
        db, teacher_id, student_ids, period_label=period_label
    )

    matched: list[dict[str, Any]] = []
    for student, classroom in rows:
        values = latest_by_student.get(student.id, {})
        ok = True
        for f in filters:
            if not _matches_filter(values.get(f["attribute"]), f.get("op", "eq"), f.get("value")):
                ok = False
                break
        if ok:
            matched.append(
                {
                    "student_id": student.id,
                    "student_code": student.student_code,
                    "full_name": student.full_name,
                    "class_name": f"{classroom.name} {classroom.section}".strip(),
                    "values": values,
                }
            )

    if sort and sort.get("attribute"):
        sort_attr = sort["attribute"]
        reverse = sort.get("direction", "asc").lower() == "desc"

        def _sort_key(item: dict[str, Any]):
            if sort_attr == "student_code":
                return (0, item["student_code"])
            if sort_attr == "full_name":
                return (0, item["full_name"].lower())
            entry = item["values"].get(sort_attr)
            if not entry:
                return (1, 0.0, "")
            if entry.get("value_number") is not None:
                return (0, float(entry["value_number"]), "")
            return (0, 0.0, (entry.get("value_text") or "").lower())

        matched.sort(key=_sort_key, reverse=reverse)

    safe_limit = max(1, min(int(limit or 25), 100))
    return {
        "total_matched": len(matched),
        "returned": len(matched[:safe_limit]),
        "students": matched[:safe_limit],
    }


def aggregate(
    db: Session,
    teacher_id: int,
    attribute: str,
    operation: str,
    group_by: str | None = None,
    period_label: str | None = None,
) -> dict[str, Any]:
    attrs = db.scalars(
        select(AttributeDefinition).where(AttributeDefinition.teacher_id == teacher_id)
    ).all()
    attr_by_key = {a.key: a for a in attrs}
    stored_list = [{"key": a.key, "label": a.label, "data_type": a.data_type} for a in attrs]

    if attribute not in attr_by_key:
        return {
            "error": "unknown_attribute",
            "unknown_attribute": attribute,
            "stored_attributes": stored_list,
        }

    if group_by and group_by not in {"class"} and group_by not in attr_by_key:
        return {
            "error": "unknown_attribute",
            "unknown_attribute": group_by,
            "stored_attributes": stored_list,
        }

    rows = db.execute(
        select(Student, ClassRoom)
        .join(ClassRoom, Student.class_id == ClassRoom.id)
        .where(ClassRoom.teacher_id == teacher_id)
    ).all()

    student_ids = [s.id for s, _ in rows]
    latest_by_student = _load_latest_values_for_students(
        db, teacher_id, student_ids, period_label=period_label
    )

    op = operation.lower().strip()
    if op not in {"avg", "min", "max", "sum", "count"}:
        return {"error": f"Unsupported operation '{operation}'. Use avg, min, max, sum, or count."}

    groups: dict[str, list[dict[str, Any]]] = {}
    for student, classroom in rows:
        values = latest_by_student.get(student.id, {})
        entry = values.get(attribute)
        if entry is None:
            continue
        if group_by == "class":
            gkey = f"{classroom.name} {classroom.section}".strip()
        elif group_by:
            g_entry = values.get(group_by)
            gkey = (g_entry.get("value_text") if g_entry else None) or "Unassigned"
        else:
            gkey = "all"
        groups.setdefault(gkey, []).append(entry)

    results: dict[str, Any] = {}
    for gkey, entries in sorted(groups.items()):
        if op == "count":
            results[gkey] = len(entries)
            continue
        nums = [float(e["value_number"]) for e in entries if e.get("value_number") is not None]
        if not nums:
            results[gkey] = None
            continue
        if op == "avg":
            results[gkey] = round(sum(nums) / len(nums), 2)
        elif op == "min":
            results[gkey] = min(nums)
        elif op == "max":
            results[gkey] = max(nums)
        elif op == "sum":
            results[gkey] = round(sum(nums), 2)

    return {
        "attribute": attribute,
        "operation": op,
        "group_by": group_by,
        "results": results,
    }
