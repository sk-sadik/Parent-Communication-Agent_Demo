from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import hash_password
from app.database import SessionLocal
from app.models import AttributeDefinition, ClassRoom, Student, Teacher

CORE_ATTRIBUTES = [
    {
        "key": "attendance",
        "label": "Attendance",
        "data_type": "percentage",
        "aliases": ["att", "att %", "attendance %", "present %"],
    },
    {
        "key": "fees",
        "label": "Fees",
        "data_type": "currency",
        "aliases": ["fee", "fees paid", "fee paid", "fee status"],
    },
    {
        "key": "remarks",
        "label": "Remarks",
        "data_type": "text",
        "aliases": ["remark", "comments", "teacher remarks"],
    },
    {
        "key": "marks",
        "label": "Marks",
        "data_type": "number",
        "aliases": ["marks obtained", "score", "marks scored"],
    },
]

DEMO_TEACHER_EMAIL = "teacher@school.edu"
DEMO_TEACHER_PASSWORD = "password123"
DEMO_TEACHER_NAME = "Ananya Sharma"

DEMO_STUDENTS = [
    ("STU001", "Aarav Mehta"),
    ("STU002", "Diya Nair"),
    ("STU003", "Rohan Kulkarni"),
    ("STU004", "Priya Deshmukh"),
    ("STU005", "Kabir Verma"),
    ("STU006", "Sneha Iyer"),
    ("STU007", "Aditya Joshi"),
    ("STU008", "Meera Krishnan"),
    ("STU009", "Vivaan Gupta"),
    ("STU010", "Ishita Bose"),
    ("STU011", "Arjun Malhotra"),
    ("STU012", "Kavya Reddy"),
    ("STU013", "Siddharth Menon"),
    ("STU014", "Neha Chatterjee"),
    ("STU015", "Pranav Patil"),
    ("STU016", "Anjali Bansal"),
    ("STU017", "Devansh Kapoor"),
    ("STU018", "Riya Sengupta"),
    ("STU019", "Karan Bhatia"),
    ("STU020", "Tanvi Kulkarni"),
]


def ensure_core_attributes(db: Session, teacher_id: int) -> list[AttributeDefinition]:
    existing = {
        attr.key: attr
        for attr in db.scalars(
            select(AttributeDefinition).where(AttributeDefinition.teacher_id == teacher_id)
        ).all()
    }
    created_or_existing: list[AttributeDefinition] = []
    for spec in CORE_ATTRIBUTES:
        if spec["key"] in existing:
            created_or_existing.append(existing[spec["key"]])
            continue
        attr = AttributeDefinition(
            teacher_id=teacher_id,
            key=spec["key"],
            label=spec["label"],
            data_type=spec["data_type"],
            aliases_json=list(spec["aliases"]),
            is_core=True,
        )
        db.add(attr)
        created_or_existing.append(attr)
    db.flush()
    return created_or_existing


def create_teacher(db: Session, name: str, email: str, password: str) -> Teacher:
    teacher = Teacher(
        name=name.strip(),
        email=email.strip().lower(),
        password_hash=hash_password(password),
    )
    db.add(teacher)
    db.flush()
    ensure_core_attributes(db, teacher.id)
    return teacher


def seed_demo_data(db: Session) -> dict[str, int]:
    teacher = db.scalar(select(Teacher).where(Teacher.email == DEMO_TEACHER_EMAIL))
    if teacher is None:
        teacher = create_teacher(
            db,
            name=DEMO_TEACHER_NAME,
            email=DEMO_TEACHER_EMAIL,
            password=DEMO_TEACHER_PASSWORD,
        )
    else:
        ensure_core_attributes(db, teacher.id)

    classroom = db.scalar(
        select(ClassRoom).where(
            ClassRoom.teacher_id == teacher.id,
            ClassRoom.name == "Grade 10",
            ClassRoom.section == "A",
        )
    )
    if classroom is None:
        classroom = ClassRoom(
            teacher_id=teacher.id,
            name="Grade 10",
            section="A",
            academic_year="2026-2027",
        )
        db.add(classroom)
        db.flush()

    existing_codes = set(
        db.scalars(select(Student.student_code).where(Student.class_id == classroom.id)).all()
    )
    added_students = 0
    for code, full_name in DEMO_STUDENTS:
        if code not in existing_codes:
            db.add(Student(class_id=classroom.id, student_code=code, full_name=full_name))
            added_students += 1

    db.commit()
    total_students = len(
        db.scalars(select(Student.id).where(Student.class_id == classroom.id)).all()
    )
    return {
        "teacher_id": teacher.id,
        "class_id": classroom.id,
        "students_added": added_students,
        "total_students": total_students,
    }


if __name__ == "__main__":
    with SessionLocal() as session:
        summary = seed_demo_data(session)
        print(
            f"Seeded teacher={DEMO_TEACHER_EMAIL} (id={summary['teacher_id']}), "
            f"class_id={summary['class_id']}, students={summary['total_students']} "
            f"(+{summary['students_added']} new)"
        )
