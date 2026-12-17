from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import require_super_admin
from app.config import settings
from app.database import get_db
from app.models import AuditLog, ClassRoom, Institute, Student, Teacher, Upload
from app.seed import create_teacher

router = APIRouter(prefix="/api/super-admin", tags=["super-admin"])


class CreateInstituteRequest(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    code: str = Field(min_length=2, max_length=50)
    plan: Literal["free", "standard", "enterprise"] = "standard"
    max_teachers: int = Field(default=50, ge=1, le=5000)
    max_students: int = Field(default=1000, ge=1, le=100000)
    admin_name: str = Field(min_length=1, max_length=200)
    admin_email: EmailStr
    admin_password: str = Field(min_length=6, max_length=128)


class UpdateInstituteRequest(BaseModel):
    status: Literal["active", "suspended"] | None = None
    plan: Literal["free", "standard", "enterprise"] | None = None
    max_teachers: int | None = Field(default=None, ge=1, le=5000)
    max_students: int | None = Field(default=None, ge=1, le=100000)


class PlatformConfigUpdate(BaseModel):
    enable_web_search: bool | None = None
    gemini_model: str | None = Field(default=None, min_length=2, max_length=100)


def _record_audit(
    db: Session,
    *,
    actor: Teacher,
    action: str,
    institute_id: int | None = None,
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


def _serialize_institute(db: Session, inst: Institute) -> dict:
    teacher_count = db.scalar(
        select(func.count(Teacher.id)).where(
            Teacher.institute_id == inst.id,
            Teacher.role == "teacher",
        )
    ) or 0
    admin_count = db.scalar(
        select(func.count(Teacher.id)).where(
            Teacher.institute_id == inst.id,
            Teacher.role == "institute_admin",
        )
    ) or 0
    student_count = db.scalar(
        select(func.count(Student.id))
        .join(ClassRoom, Student.class_id == ClassRoom.id)
        .join(Teacher, ClassRoom.teacher_id == Teacher.id)
        .where(Teacher.institute_id == inst.id)
    ) or 0
    return {
        "id": inst.id,
        "name": inst.name,
        "code": inst.code,
        "status": inst.status,
        "plan": inst.plan,
        "max_teachers": inst.max_teachers,
        "max_students": inst.max_students,
        "teacher_count": teacher_count,
        "admin_count": admin_count,
        "student_count": student_count,
        "support_access_enabled": inst.support_access_enabled,
        "support_access_expires_at": inst.support_access_expires_at,
        "created_at": inst.created_at,
    }


@router.get("/overview")
def super_admin_overview(
    _admin: Teacher = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    """Aggregate platform health only — no identifiable student data."""
    total_institutes = db.scalar(select(func.count(Institute.id))) or 0
    active_institutes = (
        db.scalar(select(func.count(Institute.id)).where(Institute.status == "active")) or 0
    )
    suspended_institutes = (
        db.scalar(select(func.count(Institute.id)).where(Institute.status == "suspended")) or 0
    )
    total_teachers = (
        db.scalar(select(func.count(Teacher.id)).where(Teacher.role == "teacher")) or 0
    )
    total_students = db.scalar(select(func.count(Student.id))) or 0
    total_uploads = db.scalar(select(func.count(Upload.id))) or 0

    return {
        "total_institutes": total_institutes,
        "active_institutes": active_institutes,
        "suspended_institutes": suspended_institutes,
        "total_teachers": total_teachers,
        "total_students": total_students,
        "total_uploads": total_uploads,
        "platform_config": {
            "gemini_configured": bool((settings.gemini_api_key or "").strip()),
            "gemini_model": settings.gemini_model,
            "enable_web_search": settings.enable_web_search,
            "telegram_configured": bool((settings.telegram_bot_token or "").strip()),
            "fcm_configured": False,
        },
    }


@router.get("/institutes")
def list_institutes(
    _admin: Teacher = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    institutes = db.scalars(select(Institute).order_by(Institute.id.asc())).all()
    return {"items": [_serialize_institute(db, inst) for inst in institutes]}


@router.post("/institutes", status_code=status.HTTP_201_CREATED)
def create_institute(
    payload: CreateInstituteRequest,
    super_admin: Teacher = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    clean_code = payload.code.strip().upper()
    if db.scalar(select(Institute).where(Institute.code == clean_code)) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Institute code already exists.",
        )

    admin_email = payload.admin_email.strip().lower()
    if db.scalar(select(Teacher).where(Teacher.email == admin_email)) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Admin email is already registered.",
        )

    inst = Institute(
        name=payload.name.strip(),
        code=clean_code,
        status="active",
        plan=payload.plan,
        max_teachers=payload.max_teachers,
        max_students=payload.max_students,
    )
    db.add(inst)
    db.flush()

    admin_user = create_teacher(
        db,
        name=payload.admin_name.strip(),
        email=admin_email,
        password=payload.admin_password,
        role="institute_admin",
        institute_id=inst.id,
    )
    _record_audit(
        db,
        actor=super_admin,
        action="institute.created",
        institute_id=inst.id,
        details={"code": clean_code, "plan": payload.plan, "admin_email": admin_email},
    )
    db.commit()
    db.refresh(inst)
    data = _serialize_institute(db, inst)
    data["admin_user"] = {"id": admin_user.id, "email": admin_user.email, "name": admin_user.name}
    return data


@router.patch("/institutes/{institute_id}")
def update_institute(
    institute_id: int,
    payload: UpdateInstituteRequest,
    super_admin: Teacher = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    inst = db.scalar(select(Institute).where(Institute.id == institute_id))
    if inst is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Institute not found")

    changes: dict = {}
    if payload.status is not None and payload.status != inst.status:
        inst.status = payload.status
        changes["status"] = payload.status
    if payload.plan is not None:
        inst.plan = payload.plan
        changes["plan"] = payload.plan
    if payload.max_teachers is not None:
        inst.max_teachers = payload.max_teachers
        changes["max_teachers"] = payload.max_teachers
    if payload.max_students is not None:
        inst.max_students = payload.max_students
        changes["max_students"] = payload.max_students

    _record_audit(
        db,
        actor=super_admin,
        action="institute.updated",
        institute_id=inst.id,
        details=changes,
    )
    db.commit()
    db.refresh(inst)
    return _serialize_institute(db, inst)


@router.patch("/platform-config")
def update_platform_config(
    payload: PlatformConfigUpdate,
    super_admin: Teacher = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    changes: dict = {}
    if payload.enable_web_search is not None:
        settings.enable_web_search = payload.enable_web_search
        changes["enable_web_search"] = payload.enable_web_search
    if payload.gemini_model is not None:
        settings.gemini_model = payload.gemini_model.strip()
        changes["gemini_model"] = settings.gemini_model

    _record_audit(
        db,
        actor=super_admin,
        action="platform.config_updated",
        details=changes,
    )
    db.commit()
    return {
        "gemini_configured": bool((settings.gemini_api_key or "").strip()),
        "gemini_model": settings.gemini_model,
        "enable_web_search": settings.enable_web_search,
        "telegram_configured": bool((settings.telegram_bot_token or "").strip()),
        "fcm_configured": False,
    }


@router.get("/institutes/{institute_id}/support-view")
def support_view_institute(
    institute_id: int,
    super_admin: Teacher = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    """Time-limited, institute-permitted, audited support inspection (still excludes student PII)."""
    inst = db.scalar(select(Institute).where(Institute.id == institute_id))
    if inst is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Institute not found")

    now = datetime.now(timezone.utc)
    expires = inst.support_access_expires_at
    if expires is not None and expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)

    if not inst.support_access_enabled or expires is None or expires <= now:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Support access requires active, time-limited permission from the Institute Admin.",
        )

    teachers = db.scalars(
        select(Teacher).where(Teacher.institute_id == inst.id).order_by(Teacher.id.asc())
    ).all()
    teacher_summaries = []
    for t in teachers:
        class_count = db.scalar(select(func.count(ClassRoom.id)).where(ClassRoom.teacher_id == t.id)) or 0
        teacher_summaries.append(
            {
                "id": t.id,
                "name": t.name,
                "email": t.email,
                "role": t.role,
                "class_count": class_count,
            }
        )

    _record_audit(
        db,
        actor=super_admin,
        action="support_access.viewed",
        institute_id=inst.id,
        details={"expires_at": expires.isoformat()},
    )
    db.commit()

    return {
        "institute": _serialize_institute(db, inst),
        "staff": teacher_summaries,
        "expires_at": expires,
    }


@router.get("/audit-logs")
def super_admin_audit_logs(
    _admin: Teacher = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    logs = db.scalars(
        select(AuditLog).order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(100)
    ).all()
    return {
        "items": [
            {
                "id": log.id,
                "institute_id": log.institute_id,
                "actor_email": log.actor_email,
                "actor_role": log.actor_role,
                "action": log.action,
                "details": log.details_json,
                "created_at": log.created_at,
            }
            for log in logs
        ]
    }
