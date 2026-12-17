from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditLog, Institute
from app.seed import (
    DEMO_INST_A_ADMIN_EMAIL,
    DEMO_INST_A_ADMIN_PASSWORD,
    DEMO_INST_B_ADMIN_EMAIL,
    DEMO_INST_B_ADMIN_PASSWORD,
    DEMO_INST_B_TEACHER_EMAIL,
    DEMO_INST_B_TEACHER_PASSWORD,
    DEMO_SUPER_ADMIN_EMAIL,
    DEMO_SUPER_ADMIN_PASSWORD,
    DEMO_TEACHER_EMAIL,
    DEMO_TEACHER_PASSWORD,
    seed_demo_data,
)


def _login(client: TestClient, email: str, password: str) -> dict:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return res.json()


def test_seed_creates_hierarchy_roles_and_two_institutes(db_session: Session):
    summary = seed_demo_data(db_session)
    assert summary["total_students"] == 20
    institutes = db_session.scalars(select(Institute).order_by(Institute.id.asc())).all()
    assert [i.code for i in institutes] == ["INST-A", "INST-B"]


def test_super_admin_powers_limits_and_support_access_gate(
    client: TestClient, db_session: Session
):
    seed = seed_demo_data(db_session)
    inst_a_id = seed["institute_a_id"]

    # Teacher cannot access Super Admin or Institute Admin endpoints
    _login(client, DEMO_TEACHER_EMAIL, DEMO_TEACHER_PASSWORD)
    assert client.get("/api/super-admin/overview").status_code == 403
    assert client.get("/api/institute-admin/overview").status_code == 403

    # Super Admin login
    sa = _login(client, DEMO_SUPER_ADMIN_EMAIL, DEMO_SUPER_ADMIN_PASSWORD)
    assert sa["role"] == "super_admin"

    ov = client.get("/api/super-admin/overview").json()
    assert ov["total_institutes"] == 2
    assert ov["total_students"] == 23  # 20 in Inst A + 3 in Inst B
    assert "Aarav" not in str(ov)  # aggregate only, no identifiable student data

    # Support access denied without Institute Admin permission
    denied = client.get(f"/api/super-admin/institutes/{inst_a_id}/support-view")
    assert denied.status_code == 403

    # Create a third institute + admin
    created = client.post(
        "/api/super-admin/institutes",
        json={
            "name": "Green Valley High",
            "code": "INST-C",
            "plan": "free",
            "max_teachers": 1,
            "max_students": 50,
            "admin_name": "Kavita Rao",
            "admin_email": "admin@greenvalley.edu",
            "admin_password": "password123",
        },
    )
    assert created.status_code == 201
    inst_c_id = created.json()["id"]

    # Suspend Institute C -> its admin cannot log in
    susp = client.patch(
        f"/api/super-admin/institutes/{inst_c_id}",
        json={"status": "suspended"},
    )
    assert susp.status_code == 200
    assert susp.json()["status"] == "suspended"

    blocked_login = client.post(
        "/api/auth/login",
        json={"email": "admin@greenvalley.edu", "password": "password123"},
    )
    assert blocked_login.status_code == 403

    # Reactivate Institute C
    client.patch(f"/api/super-admin/institutes/{inst_c_id}", json={"status": "active"})
    c_admin = _login(client, "admin@greenvalley.edu", "password123")
    assert c_admin["role"] == "institute_admin"

    # Enforce max_teachers limit = 1 on Institute C
    t1 = client.post(
        "/api/institute-admin/teachers",
        json={"name": "T1", "email": "t1@greenvalley.edu", "password": "password123"},
    )
    assert t1.status_code == 201
    t2 = client.post(
        "/api/institute-admin/teachers",
        json={"name": "T2", "email": "t2@greenvalley.edu", "password": "password123"},
    )
    assert t2.status_code == 403

    # Institute A Admin grants time-limited support access -> Super Admin can view and it is logged
    _login(client, DEMO_INST_A_ADMIN_EMAIL, DEMO_INST_A_ADMIN_PASSWORD)
    grant = client.post(
        "/api/institute-admin/support-access",
        json={"enabled": True, "duration_minutes": 30},
    )
    assert grant.status_code == 200
    assert grant.json()["support_access_enabled"] is True

    _login(client, DEMO_SUPER_ADMIN_EMAIL, DEMO_SUPER_ADMIN_PASSWORD)
    allowed = client.get(f"/api/super-admin/institutes/{inst_a_id}/support-view")
    assert allowed.status_code == 200
    assert allowed.json()["institute"]["code"] == "INST-A"

    logs = db_session.scalars(
        select(AuditLog).where(AuditLog.action == "support_access.viewed")
    ).all()
    assert len(logs) == 1

    # Expired support access is rejected
    inst_a = db_session.scalar(select(Institute).where(Institute.id == inst_a_id))
    inst_a.support_access_expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    db_session.commit()
    expired = client.get(f"/api/super-admin/institutes/{inst_a_id}/support-view")
    assert expired.status_code == 403


def test_institute_admin_tenant_isolation_between_institute_a_and_b(
    client: TestClient, db_session: Session
):
    seed_demo_data(db_session)

    # Institute A Admin sees only Institute A (20 students, STU001..STU020)
    a_user = _login(client, DEMO_INST_A_ADMIN_EMAIL, DEMO_INST_A_ADMIN_PASSWORD)
    assert a_user["role"] == "institute_admin"
    ov_a = client.get("/api/institute-admin/overview").json()
    assert ov_a["institute"]["code"] == "INST-A"
    assert ov_a["counts"]["students"] == 20

    stu_a = client.get("/api/institute-admin/students").json()
    assert stu_a["total"] == 20
    assert all(s["student_code"].startswith("STU") for s in stu_a["items"])

    # Institute B Admin sees only Institute B (3 students, OAK001..OAK003)
    b_user = _login(client, DEMO_INST_B_ADMIN_EMAIL, DEMO_INST_B_ADMIN_PASSWORD)
    assert b_user["role"] == "institute_admin"
    ov_b = client.get("/api/institute-admin/overview").json()
    assert ov_b["institute"]["code"] == "INST-B"
    assert ov_b["counts"]["students"] == 3

    stu_b = client.get("/api/institute-admin/students").json()
    assert stu_b["total"] == 3
    assert {s["student_code"] for s in stu_b["items"]} == {"OAK001", "OAK002", "OAK003"}

    # Institute B teacher also isolated
    t_b = _login(client, DEMO_INST_B_TEACHER_EMAIL, DEMO_INST_B_TEACHER_PASSWORD)
    assert t_b["role"] == "teacher"
    t_b_students = client.get("/api/students").json()
    assert t_b_students["total"] == 3
