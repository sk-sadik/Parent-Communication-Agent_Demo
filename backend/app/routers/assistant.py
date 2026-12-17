from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.assistant.faq import FAQ_ENTRIES, get_faq_by_id, get_faq_grouped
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
        "message": (
            None
            if provider is not None
            else "Built-in answers are available. Add a Gemini API key for open-ended questions."
        ),
        "suggested_questions": groups["records"] + groups["general"],
        "suggested_question_groups": groups,
        "attributes": attrs,
    }


@router.get("/faq")
def assistant_faq_list(
    _teacher: Teacher = Depends(get_current_teacher),
):
    return {
        "items": FAQ_ENTRIES,
        "categories": get_faq_grouped(),
    }


@router.post("/faq/{faq_id}")
def assistant_faq_answer(
    faq_id: int,
    _teacher: Teacher = Depends(get_current_teacher),
):
    entry = get_faq_by_id(faq_id)
    if entry is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="FAQ entry not found")
    provider = get_llm_provider()
    return {
        "configured": provider is not None,
        "answer": entry["answer"],
        "source": "builtin",
        "faq_id": entry["id"],
        "question": entry["question"],
        "llm_unavailable": False,
        "offline_suggestions": [],
        "based_on": [],
        "tool_calls_made": [],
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
