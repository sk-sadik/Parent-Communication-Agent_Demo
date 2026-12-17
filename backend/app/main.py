from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.routers.assistant import router as assistant_router
from app.routers.attributes import router as attributes_router
from app.routers.auth import router as auth_router
from app.routers.classes import router as classes_router
from app.routers.institute_admin import router as institute_admin_router
from app.routers.super_admin import router as super_admin_router
from app.routers.uploads import router as uploads_router

app = FastAPI(
    title="Student Records Portal",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_origin],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(classes_router)
app.include_router(attributes_router)
app.include_router(uploads_router)
app.include_router(assistant_router)
app.include_router(super_admin_router)
app.include_router(institute_admin_router)


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "telegram_configured": bool((settings.telegram_bot_token or "").strip()),
    }
