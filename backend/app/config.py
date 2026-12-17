from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT_DIR = Path(__file__).resolve().parents[2]
ENV_FILE = ROOT_DIR / ".env"
BACKEND_ENV_FILE = ROOT_DIR / "backend" / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=[str(ENV_FILE), str(BACKEND_ENV_FILE)],
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = "sqlite:///./student_records.db"
    jwt_secret: str = "dev-insecure-secret-change-in-production"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 1440
    cookie_secure: bool = False
    cookie_name: str = "srp_access_token"
    frontend_origin: str = "http://localhost:5173"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    enable_web_search: bool = False
    telegram_bot_token: str = ""
    max_upload_bytes: int = 10 * 1024 * 1024  # 10 MB
    upload_storage_dir: str = str(ROOT_DIR / "backend" / "storage" / "uploads")
    login_rate_limit_max: int = 10
    login_rate_limit_window_seconds: int = 60


settings = Settings()
