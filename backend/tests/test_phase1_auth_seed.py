from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import AttributeDefinition, ClassRoom, Student, Teacher
from app.seed import DEMO_TEACHER_EMAIL, DEMO_TEACHER_PASSWORD, seed_demo_data


def test_seed_creates_demo_teacher_class_students_and_core_attributes(db_session: Session):
    summary = seed_demo_data(db_session)
    assert summary["total_students"] == 20
    assert summary["students_added"] == 20

    # Idempotent second run
    summary_again = seed_demo_data(db_session)
    assert summary_again["total_students"] == 20
    assert summary_again["students_added"] == 0

    teacher = db_session.scalar(select(Teacher).where(Teacher.email == DEMO_TEACHER_EMAIL))
    assert teacher is not None

    attrs = db_session.scalars(
        select(AttributeDefinition).where(AttributeDefinition.teacher_id == teacher.id)
    ).all()
    attr_keys = {a.key for a in attrs}
    assert attr_keys == {"attendance", "fees", "remarks", "marks"}

    classes = db_session.scalars(select(ClassRoom).where(ClassRoom.teacher_id == teacher.id)).all()
    assert len(classes) == 1
    students = db_session.scalars(select(Student).where(Student.class_id == classes[0].id)).all()
    assert len(students) == 20
    assert all(s.created_by_upload_id is None for s in students)
    assert all(s.telegram_id == f"PARENT-{s.student_code}" for s in students)


def test_register_seeds_core_attributes_and_sets_httponly_samesite_lax_cookie(
    client: TestClient, db_session: Session
):
    res = client.post(
        "/api/auth/register",
        json={"name": "Teacher One", "email": "one@school.edu", "password": "secret123"},
    )
    assert res.status_code == 201
    teacher_id = res.json()["id"]
    assert res.json()["email"] == "one@school.edu"
    assert settings.cookie_name in res.cookies

    set_cookie_header = res.headers.get("set-cookie", "")
    lower_cookie = set_cookie_header.lower()
    assert "httponly" in lower_cookie
    assert "samesite=lax" in lower_cookie

    attrs = db_session.scalars(
        select(AttributeDefinition).where(AttributeDefinition.teacher_id == teacher_id)
    ).all()
    assert {a.key for a in attrs} == {"attendance", "fees", "remarks", "marks"}

    me_res = client.get("/api/auth/me")
    assert me_res.status_code == 200
    assert me_res.json()["name"] == "Teacher One"

    logout_res = client.post("/api/auth/logout")
    assert logout_res.status_code == 200

    me_after = client.get("/api/auth/me")
    assert me_after.status_code == 401


def test_login_with_seeded_demo_teacher_and_rate_limiting(
    client: TestClient, db_session: Session
):
    seed_demo_data(db_session)

    bad = client.post(
        "/api/auth/login",
        json={"email": DEMO_TEACHER_EMAIL, "password": "wrongpassword"},
    )
    assert bad.status_code == 401

    good = client.post(
        "/api/auth/login",
        json={"email": DEMO_TEACHER_EMAIL, "password": DEMO_TEACHER_PASSWORD},
    )
    assert good.status_code == 200
    assert good.json()["email"] == DEMO_TEACHER_EMAIL
    assert "samesite=lax" in good.headers.get("set-cookie", "").lower()

    # Remaining attempts up to limit should process, next should be 429
    for _ in range(settings.login_rate_limit_max - 2):
        r = client.post(
            "/api/auth/login",
            json={"email": DEMO_TEACHER_EMAIL, "password": "wrongpassword"},
        )
        assert r.status_code == 401

    blocked = client.post(
        "/api/auth/login",
        json={"email": DEMO_TEACHER_EMAIL, "password": DEMO_TEACHER_PASSWORD},
    )
    assert blocked.status_code == 429
    assert "retry-after" in {k.lower() for k in blocked.headers.keys()}
