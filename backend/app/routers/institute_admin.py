from datetime import datetime, timedelta, timezone
import math

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.auth import require_institute_admin
from app.database import get_db
from app.models import AuditLog, ClassRoom, Institute, Student, Teacher, Upload
from app.seed import create_teacher

router = APIRouter(prefix="/api/institute-admin", tags=["institute-admin"])


class CreateInstituteTeacherRequest(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)


class SupportAccessRequest(BaseModel):
    enabled: bool
    duration_minutes: int = Field(default=60, ge=5, le=480)


def _record_audit(
    db: Session,
    *,
    actor: Teacher,
    institute_id: int,
    action: str,
    details: dict | None = None,
) -> None:
    db.add(
        AuditLog(
            institute_id=institute_id,
            actor_id=actor.id,
            actor_email=actor.email,
            actor_role=actor.role,
            action=action,
            details_json=details or {},
        )
    )


def _get_own_institute(db: Session, admin: Teacher) -> Institute:
    inst = db.scalar(select(Institute).where(Institute.id == admin.institute_id))
    if inst is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Institute not found")
    return inst


@router.get("/overview")
def institute_overview(
    admin: Teacher = Depends(require_institute_admin),
    db: Session = Depends(get_db),
):
    inst = _get_own_institute(db, admin)
    teacher_count = (
        db.scalar(
            select(func.count(Teacher.id)).where(
                Teacher.institute_id == inst.id,
                Teacher.role == "teacher",
            )
        )
        or 0
    )
    class_count = (
        db.scalar(
            select(func.count(ClassRoom.id))
            .join(Teacher, ClassRoom.teacher_id == Teacher.id)
            .where(Teacher.institute_id == inst.id)
        )
        or 0
    )
    student_count = (
        db.scalar(
            select(func.count(Student.id))
            .join(ClassRoom, Student.class_id == ClassRoom.id)
            .join(Teacher, ClassRoom.teacher_id == Teacher.id)
            .where(Teacher.institute_id == inst.id)
        )
        or 0
    )
    upload_count = (
        db.scalar(
            select(func.count(Upload.id))
            .join(Teacher, Upload.teacher_id == Teacher.id)
            .where(Teacher.institute_id == inst.id)
        )
        or 0
    )
    return {
        "institute": {
            "id": inst.id,
            "name": inst.name,
            "code": inst.code,
            "status": inst.status,
            "plan": inst.plan,
            "max_teachers": inst.max_teachers,
            "max_students": inst.max_students,
            "support_access_enabled": inst.support_access_enabled,
            "support_access_expires_at": inst.support_access_expires_at,
        },
        "counts": {
            "teachers": teacher_count,
            "classes": class_count,
            "students": student_count,
            "uploads": upload_count,
        },
    }


@router.get("/teachers")
def list_institute_teachers(
    admin: Teacher = Depends(require_institute_admin),
    db: Session = Depends(get_db),
):
    teachers = db.scalars(
        select(Teacher)
        .where(Teacher.institute_id == admin.institute_id, Teacher.role == "teacher")
        .order_by(Teacher.id.asc())
    ).all()
    items = []
    for t in teachers:
        class_count = (
            db.scalar(select(func.count(ClassRoom.id)).where(ClassRoom.teacher_id == t.id)) or 0
        )
        student_count = (
            db.scalar(
                select(func.count(Student.id))
                .join(ClassRoom, Student.class_id == ClassRoom.id)
                .where(ClassRoom.teacher_id == t.id)
            )
            or 0
        )
        items.append(
            {
                "id": t.id,
                "name": t.name,
                "email": t.email,
                "class_count": class_count,
                "student_count": student_count,
                "created_at": t.created_at,
            }
        )
    return {"items": items}


@router.post("/teachers", status_code=status.HTTP_201_CREATED)
def create_institute_teacher(
    payload: CreateInstituteTeacherRequest,
    admin: Teacher = Depends(require_institute_admin),
    db: Session = Depends(get_db),
):
    inst = _get_own_institute(db, admin)
    current_count = (
        db.scalar(
            select(func.count(Teacher.id)).where(
                Teacher.institute_id == inst.id,
                Teacher.role == "teacher",
            )
        )
        or 0
    )
    if current_count >= inst.max_teachers:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Plan limit reached ({inst.max_teachers} teachers max).",
        )

    email = payload.email.strip().lower()
    if db.scalar(select(Teacher).where(Teacher.email == email)) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email is already registered.",
        )

    teacher = create_teacher(
        db,
        name=payload.name.strip(),
        email=email,
        password=payload.password,
        role="teacher",
        institute_id=inst.id,
    )
    _record_audit(
        db,
        actor=admin,
        institute_id=inst.id,
        action="teacher.created",
        details={"teacher_email": email, "teacher_name": teacher.name},
    )
    db.commit()
    db.refresh(teacher)
    return {
        "id": teacher.id,
        "name": teacher.name,
        "email": teacher.email,
        "role": teacher.role,
        "institute_id": teacher.institute_id,
        "created_at": teacher.created_at,
    }


@router.get("/classes")
def list_institute_classes(
    admin: Teacher = Depends(require_institute_admin),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        select(ClassRoom, Teacher)
        .join(Teacher, ClassRoom.teacher_id == Teacher.id)
        .where(Teacher.institute_id == admin.institute_id)
        .order_by(ClassRoom.id.asc())
    ).all()
    items = []
    for cls, t in rows:
        student_count = (
            db.scalar(select(func.count(Student.id)).where(Student.class_id == cls.id)) or 0
        )
        items.append(
            {
                "id": cls.id,
                "name": cls.name,
                "section": cls.section,
                "academic_year": cls.academic_year,
                "teacher_name": t.name,
                "teacher_email": t.email,
                "student_count": student_count,
            }
        )
    return {"items": items}


@router.get("/students")
def list_institute_students(
    search: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    admin: Teacher = Depends(require_institute_admin),
    db: Session = Depends(get_db),
):
    base_stmt = (
        select(Student, ClassRoom, Teacher)
        .join(ClassRoom, Student.class_id == ClassRoom.id)
        .join(Teacher, ClassRoom.teacher_id == Teacher.id)
        .where(Teacher.institute_id == admin.institute_id)
    )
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

    rows = db.execute(
        base_stmt.order_by(Student.student_code.asc(), Student.id.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    return {
        "items": [
            {
                "id": s.id,
                "student_code": s.student_code,
                "full_name": s.full_name,
                "telegram_id": s.telegram_id,
                "class_name": f"{c.name} {c.section}".strip(),
                "teacher_name": t.name,
            }
            for s, c, t in rows
        ],
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
    }


@router.get("/uploads")
def list_institute_uploads(
    admin: Teacher = Depends(require_institute_admin),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        select(Upload, ClassRoom, Teacher)
        .join(ClassRoom, Upload.class_id == ClassRoom.id)
        .join(Teacher, Upload.teacher_id == Teacher.id)
        .where(Teacher.institute_id == admin.institute_id)
        .order_by(Upload.created_at.desc(), Upload.id.desc())
        .limit(100)
    ).all()
    return {
        "items": [
            {
                "id": u.id,
                "filename": u.filename,
                "file_type": u.file_type,
                "status": u.status,
                "period_label": u.period_label,
                "class_name": f"{c.name} {c.section}".strip(),
                "teacher_name": t.name,
                "created_at": u.created_at,
            }
            for u, c, t in rows
        ]
    }


@router.post("/support-access")
def set_support_access(
    payload: SupportAccessRequest,
    admin: Teacher = Depends(require_institute_admin),
    db: Session = Depends(get_db),
):
    inst = _get_own_institute(db, admin)
    if payload.enabled:
        inst.support_access_enabled = True
        inst.support_access_expires_at = datetime.now(timezone.utc) + timedelta(
            minutes=payload.duration_minutes
        )
        action = "support_access.granted"
        details = {"duration_minutes": payload.duration_minutes}
    else:
        inst.support_access_enabled = False
        inst.support_access_expires_at = None
        action = "support_access.revoked"
        details = {}

    _record_audit(db, actor=admin, institute_id=inst.id, action=action, details=details)
    db.commit()
    db.refresh(inst)
    return {
        "support_access_enabled": inst.support_access_enabled,
        "support_access_expires_at": inst.support_access_expires_at,
    }


@router.get("/audit-logs")
def institute_audit_logs(
    admin: Teacher = Depends(require_institute_admin),
    db: Session = Depends(get_db),
):
    logs = db.scalars(
        select(AuditLog)
        .where(AuditLog.institute_id == admin.institute_id)
        .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .limit(100)
    ).all()
    return {
        "items": [
            {
                "id": log.id,
                "actor_email": log.actor_email,
                "actor_role": log.actor_role,
                "action": log.action,
                "details": log.details_json,
                "created_at": log.created_at,
            }
            for log in logs
        ]
    }
