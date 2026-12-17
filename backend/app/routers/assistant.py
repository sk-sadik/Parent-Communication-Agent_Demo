from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.assistant.service import get_suggested_questions, run_assistant_chat
from app.assistant.tools import list_attributes
from app.auth import get_current_teacher
from app.database import get_db
from app.llm.gemini import get_llm_provider
from app.models import Teacher

router = APIRouter(prefix="/api/assistant", tags=["assistant"])


class ChatMessage(BaseModel):
    role: str = Field(pattern="^(user|assistant)$")
    content: str = Field(min_length=1, max_length=4000)


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1)


@router.get("/status")
def assistant_status(
    teacher: Teacher = Depends(get_current_teacher),
    db: Session = Depends(get_db),
):
    provider = get_llm_provider()
    attrs = list_attributes(db, teacher.id)["attributes"]
    groups = get_suggested_questions(db, teacher.id)
    return {
        "configured": provider is not None,
        "message": None if provider is not None else "Assistant needs an API key",
        "suggested_questions": groups["records"] + groups["general"],
        "suggested_question_groups": groups,
        "attributes": attrs,
    }


@router.post("/chat")
def assistant_chat(
    payload: ChatRequest,
    teacher: Teacher = Depends(get_current_teacher),
    db: Session = Depends(get_db),
):
    provider = get_llm_provider()
    return run_assistant_chat(
        db=db,
        teacher_id=teacher.id,
        messages=[m.model_dump() for m in payload.messages],
        llm_provider=provider,
    )
