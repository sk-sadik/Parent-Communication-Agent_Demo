from datetime import date, datetime, timezone
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Institute(Base):
    __tablename__ = "institutes"
    __table_args__ = (
        CheckConstraint("status IN ('active', 'suspended')", name="ck_institutes_status"),
        CheckConstraint("plan IN ('free', 'standard', 'enterprise')", name="ck_institutes_plan"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    code: Mapped[str] = mapped_column(String(50), unique=True, nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")
    plan: Mapped[str] = mapped_column(String(30), nullable=False, default="standard")
    max_teachers: Mapped[int] = mapped_column(Integer, nullable=False, default=50)
    max_students: Mapped[int] = mapped_column(Integer, nullable=False, default=1000)
    support_access_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    support_access_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    users: Mapped[list["Teacher"]] = relationship(back_populates="institute")
    audit_logs: Mapped[list["AuditLog"]] = relationship(back_populates="institute")


class Teacher(Base):
    __tablename__ = "teachers"
    __table_args__ = (
        CheckConstraint(
            "role IN ('super_admin', 'institute_admin', 'teacher')",
            name="ck_teachers_role",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    institute_id: Mapped[int | None] = mapped_column(
        ForeignKey("institutes.id", ondelete="SET NULL"), nullable=True, index=True
    )
    role: Mapped[str] = mapped_column(String(30), nullable=False, default="teacher")
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    institute: Mapped["Institute | None"] = relationship(back_populates="users")
    classes: Mapped[list["ClassRoom"]] = relationship(back_populates="teacher", cascade="all, delete-orphan")
    attributes: Mapped[list["AttributeDefinition"]] = relationship(back_populates="teacher", cascade="all, delete-orphan")
    uploads: Mapped[list["Upload"]] = relationship(back_populates="teacher", cascade="all, delete-orphan")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    institute_id: Mapped[int | None] = mapped_column(
        ForeignKey("institutes.id", ondelete="SET NULL"), nullable=True, index=True
    )
    actor_id: Mapped[int | None] = mapped_column(
        ForeignKey("teachers.id", ondelete="SET NULL"), nullable=True, index=True
    )
    actor_email: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    actor_role: Mapped[str] = mapped_column(String(30), nullable=False, default="teacher")
    action: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    details_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    institute: Mapped["Institute | None"] = relationship(back_populates="audit_logs")


class ClassRoom(Base):
    __tablename__ = "classes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    teacher_id: Mapped[int] = mapped_column(ForeignKey("teachers.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    section: Mapped[str] = mapped_column(String(50), nullable=False, default="")
    academic_year: Mapped[str] = mapped_column(String(50), nullable=False, default="2026-2027")

    teacher: Mapped["Teacher"] = relationship(back_populates="classes")
    students: Mapped[list["Student"]] = relationship(back_populates="classroom", cascade="all, delete-orphan")
    uploads: Mapped[list["Upload"]] = relationship(back_populates="classroom", cascade="all, delete-orphan")


class Student(Base):
    __tablename__ = "students"
    __table_args__ = (UniqueConstraint("class_id", "student_code", name="uq_students_class_code"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id", ondelete="CASCADE"), nullable=False, index=True)
    student_code: Mapped[str] = mapped_column(String(64), nullable=False)
    full_name: Mapped[str] = mapped_column(String(200), nullable=False)
    telegram_id: Mapped[str | None] = mapped_column(String(64), nullable=True, unique=True, index=True)
    telegram_chat_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    created_by_upload_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)

    classroom: Mapped["ClassRoom"] = relationship(back_populates="students")
    values: Mapped[list["StudentValue"]] = relationship(back_populates="student", cascade="all, delete-orphan")


class Upload(Base):
    __tablename__ = "uploads"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending_review', 'committed', 'failed', 'undone')",
            name="ck_uploads_status",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    teacher_id: Mapped[int] = mapped_column(ForeignKey("teachers.id", ondelete="CASCADE"), nullable=False, index=True)
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id", ondelete="CASCADE"), nullable=False, index=True)
    period_label: Mapped[str | None] = mapped_column(String(100), nullable=True)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    file_type: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="pending_review")
    summary_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    teacher: Mapped["Teacher"] = relationship(back_populates="uploads")
    classroom: Mapped["ClassRoom"] = relationship(back_populates="uploads")
    values: Mapped[list["StudentValue"]] = relationship(back_populates="upload", cascade="all, delete-orphan")


class AttributeDefinition(Base):
    __tablename__ = "attribute_definitions"
    __table_args__ = (
        UniqueConstraint("teacher_id", "key", name="uq_attr_teacher_key"),
        CheckConstraint(
            "data_type IN ('number', 'text', 'date', 'percentage', 'currency', 'boolean')",
            name="ck_attr_data_type",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    teacher_id: Mapped[int] = mapped_column(ForeignKey("teachers.id", ondelete="CASCADE"), nullable=False, index=True)
    key: Mapped[str] = mapped_column(String(120), nullable=False)
    label: Mapped[str] = mapped_column(String(200), nullable=False)
    data_type: Mapped[str] = mapped_column(String(30), nullable=False, default="text")
    aliases_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    is_core: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_by_upload_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    teacher: Mapped["Teacher"] = relationship(back_populates="attributes")
    values: Mapped[list["StudentValue"]] = relationship(back_populates="attribute", cascade="all, delete-orphan")


class StudentValue(Base):
    __tablename__ = "student_values"
    __table_args__ = (
        Index("ix_student_values_lookup", "student_id", "attribute_id", "period_label", "id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), nullable=False, index=True)
    attribute_id: Mapped[int] = mapped_column(
        ForeignKey("attribute_definitions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    period_label: Mapped[str | None] = mapped_column(String(100), nullable=True)
    value_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    value_number: Mapped[float | None] = mapped_column(Float, nullable=True)
    value_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    upload_id: Mapped[int] = mapped_column(ForeignKey("uploads.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    student: Mapped["Student"] = relationship(back_populates="values")
    attribute: Mapped["AttributeDefinition"] = relationship(back_populates="values")
    upload: Mapped["Upload"] = relationship(back_populates="values")
