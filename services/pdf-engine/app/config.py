from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    internal_service_secret: str = "dev-nativepdf-internal-secret-change-in-prod"
    max_upload_mb: int = 50
    ocr_concurrency: int = 1  # per worker process
    engine_version: str = "1.0.0"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
