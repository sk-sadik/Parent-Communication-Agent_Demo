from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import (
    clear_auth_cookie,
    create_access_token,
    get_current_teacher,
    set_auth_cookie,
    verify_password,
)
from app.database import get_db
from app.models import Teacher
from app.rate_limit import enforce_login_rate_limit
from app.schemas import LoginRequest, RegisterRequest, TeacherOut
from app.seed import create_teacher, ensure_core_attributes

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register", response_model=TeacherOut, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, response: Response, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    existing = db.scalar(select(Teacher).where(Teacher.email == email))
    if existing is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email is already registered")

    teacher = create_teacher(db, name=payload.name.strip(), email=email, password=payload.password)
    db.commit()
    db.refresh(teacher)

    token = create_access_token(teacher.id)
    set_auth_cookie(response, token)
    return teacher


@router.post("/login", response_model=TeacherOut)
def login(payload: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    enforce_login_rate_limit(request, email=email)

    teacher = db.scalar(select(Teacher).where(Teacher.email == email))
    if teacher is None or not verify_password(payload.password, teacher.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")

    ensure_core_attributes(db, teacher.id)
    db.commit()

    token = create_access_token(teacher.id)
    set_auth_cookie(response, token)
    return teacher


@router.post("/logout")
def logout(response: Response):
    clear_auth_cookie(response)
    return {"ok": True}


@router.get("/me", response_model=TeacherOut)
def me(teacher: Teacher = Depends(get_current_teacher)):
    return teacher
