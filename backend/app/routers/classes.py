import math
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.auth import get_current_teacher
from app.database import get_db
from app.models import AttributeDefinition, ClassRoom, Student, StudentValue, Teacher, Upload
from app.schemas import ClassCreate, ClassOut

router = APIRouter(prefix="/api", tags=["classes-and-students"])


@router.get("/classes", response_model=list[ClassOut])
def list_classes(
    teacher: Teacher = Depends(get_current_teacher),
    db: Session = Depends(get_db),
):
    classes = db.scalars(
        select(ClassRoom)
        .where(ClassRoom.teacher_id == teacher.id)
        .order_by(ClassRoom.id.asc())
    ).all()

    results: list[ClassOut] = []
    for cls in classes:
        student_count = db.scalar(
            select(func.count(Student.id)).where(Student.class_id == cls.id)
        ) or 0
        last_upload_at = db.scalar(
            select(func.max(Upload.created_at)).where(
                Upload.class_id == cls.id,
                Upload.teacher_id == teacher.id,
                Upload.status == "committed",
            )
        )
        results.append(
            ClassOut(
                id=cls.id,
                name=cls.name,
                section=cls.section,
                academic_year=cls.academic_year,
                student_count=student_count,
                last_upload_at=last_upload_at,
            )
        )
    return results


@router.post("/classes", response_model=ClassOut, status_code=status.HTTP_201_CREATED)
def create_class(
    payload: ClassCreate,
    teacher: Teacher = Depends(get_current_teacher),
    db: Session = Depends(get_db),
):
    classroom = ClassRoom(
        teacher_id=teacher.id,
        name=payload.name.strip(),
        section=payload.section.strip(),
        academic_year=payload.academic_year.strip() or "2026-2027",
    )
    db.add(classroom)
    db.commit()
    db.refresh(classroom)
    return ClassOut(
        id=classroom.id,
        name=classroom.name,
        section=classroom.section,
        academic_year=classroom.academic_year,
        student_count=0,
        last_upload_at=None,
    )


@router.get("/students")
def list_students(
    class_id: int | None = None,
    search: str | None = None,
    period: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    teacher: Teacher = Depends(get_current_teacher),
    db: Session = Depends(get_db),
):
    if class_id is not None:
        cls = db.scalar(
            select(ClassRoom).where(ClassRoom.id == class_id, ClassRoom.teacher_id == teacher.id)
        )
        if cls is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Class not found")

    base_stmt = (
        select(Student, ClassRoom)
        .join(ClassRoom, Student.class_id == ClassRoom.id)
        .where(ClassRoom.teacher_id == teacher.id)
    )
    if class_id is not None:
        base_stmt = base_stmt.where(Student.class_id == class_id)
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        base_stmt = base_stmt.where(
            or_(
                Student.student_code.ilike(pattern),
                Student.full_name.ilike(pattern),
                Student.telegram_id.ilike(pattern),
            )
        )

    total = db.scalar(select(func.count()).select_from(base_stmt.subquery())) or 0
    total_pages = max(1, math.ceil(total / page_size))

    paged_rows = db.execute(
        base_stmt.order_by(Student.student_code.asc(), Student.id.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    student_ids = [s.id for s, _ in paged_rows]
    attrs_by_id = {
        a.id: a
        for a in db.scalars(
            select(AttributeDefinition).where(AttributeDefinition.teacher_id == teacher.id)
        ).all()
    }

    # Fetch distinct period labels across teacher's accessible values
    period_stmt = (
        select(StudentValue.period_label)
        .join(Student, StudentValue.student_id == Student.id)
        .join(ClassRoom, Student.class_id == ClassRoom.id)
        .where(
            ClassRoom.teacher_id == teacher.id,
            StudentValue.period_label.is_not(None),
        )
        .distinct()
    )
    if class_id is not None:
        period_stmt = period_stmt.where(Student.class_id == class_id)
    periods = sorted([p for p in db.scalars(period_stmt).all() if p])

    latest_values_by_student: dict[int, dict[str, Any]] = {sid: {} for sid in student_ids}
    if student_ids:
        val_stmt = select(StudentValue).where(StudentValue.student_id.in_(student_ids))
        if period and period.strip():
            val_stmt = val_stmt.where(StudentValue.period_label == period.strip())
        # Ascending by id so later rows overwrite earlier rows -> latest value wins
        val_stmt = val_stmt.order_by(StudentValue.id.asc())

        for sv in db.scalars(val_stmt).all():
            attr = attrs_by_id.get(sv.attribute_id)
            if attr is None:
                continue
            latest_values_by_student[sv.student_id][attr.key] = {
                "value_text": sv.value_text,
                "value_number": sv.value_number,
                "value_date": sv.value_date.isoformat() if sv.value_date else None,
                "period_label": sv.period_label,
                "upload_id": sv.upload_id,
                "created_at": sv.created_at,
            }

    items = []
    for student, classroom in paged_rows:
        class_label = f"{classroom.name} {classroom.section}".strip()
        items.append(
            {
                "id": student.id,
                "class_id": student.class_id,
                "class_name": class_label,
                "student_code": student.student_code,
                "full_name": student.full_name,
                "telegram_id": student.telegram_id,
                "telegram_linked": bool(student.telegram_chat_id),
                "values": latest_values_by_student.get(student.id, {}),
            }
        )

    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
        "periods": periods,
    }


@router.get("/students/{student_id}")
def get_student_profile(
    student_id: int,
    teacher: Teacher = Depends(get_current_teacher),
    db: Session = Depends(get_db),
):
    row = db.execute(
        select(Student, ClassRoom)
        .join(ClassRoom, Student.class_id == ClassRoom.id)
        .where(Student.id == student_id, ClassRoom.teacher_id == teacher.id)
    ).first()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found")

    student, classroom = row
    attrs = db.scalars(
        select(AttributeDefinition)
        .where(AttributeDefinition.teacher_id == teacher.id)
        .order_by(AttributeDefinition.is_core.desc(), AttributeDefinition.id.asc())
    ).all()

    val_rows = db.execute(
        select(StudentValue, Upload)
        .join(Upload, StudentValue.upload_id == Upload.id)
        .where(StudentValue.student_id == student.id)
        .order_by(StudentValue.id.desc())
    ).all()

    history_by_attr_id: dict[int, list[dict[str, Any]]] = {}
    for sv, upload in val_rows:
        history_by_attr_id.setdefault(sv.attribute_id, []).append(
            {
                "id": sv.id,
                "value_text": sv.value_text,
                "value_number": sv.value_number,
                "value_date": sv.value_date.isoformat() if sv.value_date else None,
                "period_label": sv.period_label,
                "upload_id": sv.upload_id,
                "source_filename": upload.filename,
                "created_at": sv.created_at,
            }
        )

    parameters = []
    for attr in attrs:
        history = history_by_attr_id.get(attr.id, [])
        latest = history[0] if history else None
        parameters.append(
            {
                "attribute_id": attr.id,
                "key": attr.key,
                "label": attr.label,
                "data_type": attr.data_type,
                "is_core": attr.is_core,
                "latest": latest,
                "history": history,
            }
        )

    return {
        "id": student.id,
        "class_id": student.class_id,
        "class_name": f"{classroom.name} {classroom.section}".strip(),
        "academic_year": classroom.academic_year,
        "student_code": student.student_code,
        "full_name": student.full_name,
        "telegram_id": student.telegram_id,
        "telegram_linked": bool(student.telegram_chat_id),
        "parameters": parameters,
    }
