import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.routers.assistant import router as assistant_router
from app.routers.attributes import router as attributes_router
from app.routers.auth import router as auth_router
from app.routers.classes import router as classes_router
from app.routers.uploads import router as uploads_router
from app.telegram_bot import start_telegram_polling_if_configured


@asynccontextmanager
async def lifespan(_app: FastAPI):
    bot_task = start_telegram_polling_if_configured()
    try:
        yield
    finally:
        if bot_task is not None:
            bot_task.cancel()
            try:
                await bot_task
            except (asyncio.CancelledError, Exception):
                pass


app = FastAPI(
    title="Student Records Portal",
    version="0.1.0",
    lifespan=lifespan,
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


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "telegram_configured": bool((settings.telegram_bot_token or "").strip()),
    }
