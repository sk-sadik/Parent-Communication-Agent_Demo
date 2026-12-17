from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_teacher
from app.config import settings
from app.database import get_db
from app.ingestion.reader import IngestionError
from app.ingestion.service import (
    build_preview,
    commit_upload,
    format_preview_response,
    undo_upload,
)
from app.llm.gemini import get_llm_provider
from app.models import ClassRoom, Teacher, Upload

router = APIRouter(prefix="/api/uploads", tags=["uploads"])


class UnmatchedCreateItem(BaseModel):
    row_number: int
    student_code: str | None = None
    full_name: str | None = None


class CommitUploadRequest(BaseModel):
    mapping_overrides: dict[str, str] = Field(default_factory=dict)
    ignored_columns: list[str] = Field(default_factory=list)
    create_unmatched_rows: list[UnmatchedCreateItem | int] = Field(default_factory=list)


@router.post("")
async def create_upload_preview(
    class_id: int = Form(...),
    period_label: str | None = Form(default=None),
    file: UploadFile = File(...),
    teacher: Teacher = Depends(get_current_teacher),
    db: Session = Depends(get_db),
):
    classroom = db.scalar(
        select(ClassRoom).where(ClassRoom.id == class_id, ClassRoom.teacher_id == teacher.id)
    )
    if classroom is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Class not found")

    file_bytes = await file.read()
    filename = file.filename or "upload.csv"
    if len(file_bytes) > settings.max_upload_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File exceeds the 10 MB size limit.",
        )

    try:
        return build_preview(
            db=db,
            teacher_id=teacher.id,
            class_id=class_id,
            filename=filename,
            file_bytes=file_bytes,
            period_label=period_label,
            llm_provider=get_llm_provider(),
        )
    except IngestionError as exc:
        ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else "unknown"
        failed_upload = Upload(
            teacher_id=teacher.id,
            class_id=class_id,
            period_label=period_label.strip() if period_label and period_label.strip() else None,
            filename=filename,
            file_type=ext[:20],
            status="failed",
            summary_json={"error": str(exc)},
        )
        db.add(failed_upload)
        db.commit()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/{upload_id}/commit")
def commit_upload_endpoint(
    upload_id: int,
    payload: CommitUploadRequest | None = None,
    teacher: Teacher = Depends(get_current_teacher),
    db: Session = Depends(get_db),
):
    req = payload or CommitUploadRequest()
    create_items: list[dict[str, Any] | int] = [
        item if isinstance(item, int) else item.model_dump()
        for item in req.create_unmatched_rows
    ]
    try:
        return commit_upload(
            db=db,
            teacher_id=teacher.id,
            upload_id=upload_id,
            mapping_overrides=req.mapping_overrides,
            ignored_columns=req.ignored_columns,
            create_unmatched_rows=create_items,
        )
    except IngestionError as exc:
        status_code = (
            status.HTTP_404_NOT_FOUND
            if "not found" in str(exc).lower()
            else status.HTTP_400_BAD_REQUEST
        )
        raise HTTPException(status_code=status_code, detail=str(exc)) from exc


@router.post("/{upload_id}/undo")
def undo_upload_endpoint(
    upload_id: int,
    teacher: Teacher = Depends(get_current_teacher),
    db: Session = Depends(get_db),
):
    try:
        return undo_upload(db=db, teacher_id=teacher.id, upload_id=upload_id)
    except IngestionError as exc:
        status_code = (
            status.HTTP_404_NOT_FOUND
            if "not found" in str(exc).lower()
            else status.HTTP_400_BAD_REQUEST
        )
        raise HTTPException(status_code=status_code, detail=str(exc)) from exc


@router.get("")
def list_uploads(
    class_id: int | None = None,
    teacher: Teacher = Depends(get_current_teacher),
    db: Session = Depends(get_db),
):
    stmt = (
        select(Upload, ClassRoom)
        .join(ClassRoom, Upload.class_id == ClassRoom.id)
        .where(Upload.teacher_id == teacher.id)
    )
    if class_id is not None:
        stmt = stmt.where(Upload.class_id == class_id)
    stmt = stmt.order_by(Upload.created_at.desc(), Upload.id.desc())

    rows = db.execute(stmt).all()
    items = []
    for upload, classroom in rows:
        summary = upload.summary_json or {}
        class_label = f"{classroom.name} {classroom.section}".strip()
        items.append(
            {
                "id": upload.id,
                "class_id": upload.class_id,
                "class_name": class_label,
                "period_label": upload.period_label,
                "filename": upload.filename,
                "file_type": upload.file_type,
                "status": upload.status,
                "counts": summary.get("counts", {}),
                "commit_result": summary.get("commit_result"),
                "undo_result": summary.get("undo_result"),
                "warnings": summary.get("warnings", []),
                "error": summary.get("error"),
                "created_at": upload.created_at,
            }
        )
    return {"items": items}


@router.get("/{upload_id}")
def get_upload(
    upload_id: int,
    teacher: Teacher = Depends(get_current_teacher),
    db: Session = Depends(get_db),
):
    upload = db.scalar(
        select(Upload).where(Upload.id == upload_id, Upload.teacher_id == teacher.id)
    )
    if upload is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Upload not found")
    return format_preview_response(upload)
