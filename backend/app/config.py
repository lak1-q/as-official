from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "sqlite:///./asutp.db"
    secret_key: str = "dev-secret-change-me-dev-secret-change-me"
    token_ttl_days: int = 30
    # Пользователь с этим e-mail получает права администратора при регистрации
    admin_email: str | None = None
    cors_origins: str = "http://localhost:5173"

    # Правила геймификации (раздел 7 MVP)
    max_mistakes: int = 3
    lesson_xp: int = 10
    perfect_bonus_xp: int = 5
    # Максимум минут, которые засчитываются за одну попытку (защита от «забытого» открытого урока)
    max_attempt_minutes: float = 30.0

    # Напоминания по e-mail. Если smtp_host пустой, письма только пишутся в лог.
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_user: str | None = None
    smtp_password: str | None = None
    smtp_from: str = "asutp-learn@localhost"
    reminders_enabled: bool = True
    news_enabled: bool = True

    # Сервис запуска кода (контейнер runner). Пусто — код запускается локально, без изоляции контейнера:
    # годится только для разработки и тестов.
    runner_url: str | None = None

    # Общий ключ ИИ-помощника хранится только на сервере.
    sharellm_api_key: str | None = None
    sharellm_base_url: str = "https://sharellm.net/v1"
    # Точные ID из каталога аккаунта. Для поиска нужна модель с Responses + web_search.
    sharellm_model: str = ""
    sharellm_search_model: str = ""
    sharellm_timeout_seconds: float = 90.0


settings = Settings()
