from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_teacher
from app.database import get_db
from app.models import AttributeDefinition, Teacher

router = APIRouter(prefix="/api/attributes", tags=["attributes"])


@router.get("")
def list_attributes(
    teacher: Teacher = Depends(get_current_teacher),
    db: Session = Depends(get_db),
):
    attrs = db.scalars(
        select(AttributeDefinition)
        .where(AttributeDefinition.teacher_id == teacher.id)
        .order_by(AttributeDefinition.is_core.desc(), AttributeDefinition.id.asc())
    ).all()
    return {
        "items": [
            {
                "id": a.id,
                "key": a.key,
                "label": a.label,
                "data_type": a.data_type,
                "aliases": list(a.aliases_json or []),
                "is_core": a.is_core,
                "created_at": a.created_at,
            }
            for a in attrs
        ]
    }
