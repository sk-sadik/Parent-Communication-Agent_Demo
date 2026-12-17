from datetime import datetime
from pydantic import BaseModel, EmailStr, Field


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1)


class RegisterRequest(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)


class TeacherOut(BaseModel):
    id: int
    name: str
    email: str
    role: str = "teacher"
    institute_id: int | None = None
    institute_name: str | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class ClassCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    section: str = Field(default="", max_length=50)
    academic_year: str = Field(default="2026-2027", max_length=50)


class ClassOut(BaseModel):
    id: int
    name: str
    section: str
    academic_year: str
    student_count: int = 0
    last_upload_at: datetime | None = None
