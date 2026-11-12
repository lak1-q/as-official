import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .db import init_db
from .reminders import reminder_loop
from .routers import admin, assistant, auth, exams, learning, plc, progress, news
from .news import news_loop


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    task = asyncio.create_task(reminder_loop()) if settings.reminders_enabled else None
    news_task = asyncio.create_task(news_loop()) if settings.news_enabled else None
    yield
    if task:
        task.cancel()
    if news_task:
        news_task.cancel()
        try:
            await news_task
        except asyncio.CancelledError:
            pass


app = FastAPI(title="АСУТП: обучение в стиле Duolingo", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(learning.router)
app.include_router(progress.router)
app.include_router(plc.router)
app.include_router(exams.router)
app.include_router(admin.router)
app.include_router(news.router)
app.include_router(assistant.router)


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok"}
