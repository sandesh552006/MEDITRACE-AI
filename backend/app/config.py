from __future__ import annotations

import os
from pathlib import Path
from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parent.parent
IS_VERCEL = bool(os.getenv("VERCEL") or os.getenv("VERCEL_ENV"))
DEFAULT_DATA_DIR = Path("/tmp/meditrace") if IS_VERCEL else (BACKEND_ROOT / "data")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BACKEND_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = f"sqlite:///{(DEFAULT_DATA_DIR / 'meditrace.db').as_posix()}"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    embedding_provider: str = "auto"
    chroma_persist_dir: str = str(DEFAULT_DATA_DIR / "chroma")
    upload_dir: str = str(DEFAULT_DATA_DIR / "uploads")
    max_upload_size_mb: int = 25
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    app_version: str = "1.0.0-hackathon"
    environment: str = "development-demo"
    demo_actor: str = "Dr. Demo Workspace"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def is_gemini_configured(self) -> bool:
        return bool(self.gemini_api_key and self.gemini_api_key.strip() and not self.gemini_api_key.startswith("your-"))

    def ensure_dirs(self) -> None:
        Path(self.upload_dir).mkdir(parents=True, exist_ok=True)
        Path(self.chroma_persist_dir).mkdir(parents=True, exist_ok=True)
        if self.database_url.startswith("sqlite:///"):
            db_path = self.database_url.replace("sqlite:///", "", 1)
            if db_path and not db_path.startswith(":memory:"):
                Path(db_path).parent.mkdir(parents=True, exist_ok=True)


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    # Normalize relative sqlite/chroma/upload paths against BACKEND_ROOT
    if settings.database_url.startswith("sqlite:///./"):
        rel = settings.database_url.replace("sqlite:///./", "", 1)
        settings.database_url = f"sqlite:///{(BACKEND_ROOT / rel).as_posix()}"
    if settings.upload_dir.startswith("./"):
        settings.upload_dir = str((BACKEND_ROOT / settings.upload_dir[2:]).resolve())
    if settings.chroma_persist_dir.startswith("./"):
        settings.chroma_persist_dir = str((BACKEND_ROOT / settings.chroma_persist_dir[2:]).resolve())
    settings.ensure_dirs()
    return settings
