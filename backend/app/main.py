import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.admin.candidates import router as admin_candidates_router
from app.admin.concepts import router as admin_concepts_router
from app.admin.exams import router as admin_exams_router
from app.admin.jobs import router as admin_jobs_router
from app.admin.overview import router as admin_overview_router
from app.admin.questions import router as admin_questions_router
from app.admin.sources import router as admin_sources_router
from app.admin.topics import router as admin_topics_router
from app.admin.users import router as admin_users_router
from app.auth.deps import require_origin
from app.auth.router import router as auth_router
from app.config import Settings
from app.db import get_db, make_engine, make_sessionmaker
from app.embeddings import OpenAiEmbeddings
from app.generation_runner import GenerationRunner
from app.llm import OpenAiJsonLlm
from app.user.exams import router as user_exams_router
from app.user.insights import router as user_insights_router
from app.user.library import router as user_library_router
from app.user.study import router as user_study_router
from app.user.topics import router as user_topics_router

log = logging.getLogger(__name__)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    engine = make_engine(settings.database_url)
    sessionmaker = make_sessionmaker(engine)
    embedder = OpenAiEmbeddings(settings) if settings.embedding_model else None
    runner = GenerationRunner(
        engine=engine,
        sessionmaker=sessionmaker,
        settings=settings,
        llm=OpenAiJsonLlm(settings),
        embedder=embedder,
    )

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        if settings.generation_enabled and not await runner.start():
            log.info("Another api instance owns the generation runner lock")
        yield
        await runner.stop()
        await engine.dispose()

    # Interactive docs only exist in dev, and live under /api so the nginx
    # `/api/` location reaches them.
    dev = settings.environment == "dev"
    app = FastAPI(
        title="Quizzes and Flashcards",
        docs_url="/api/docs" if dev else None,
        openapi_url="/api/openapi.json" if dev else None,
        redoc_url=None,
        dependencies=[Depends(require_origin)],
        lifespan=lifespan,
    )
    app.state.settings = settings
    app.state.engine = engine
    app.state.sessionmaker = sessionmaker
    app.state.embedder = embedder

    @app.get("/api/health", tags=["ops"])
    async def health(db: AsyncSession = Depends(get_db)) -> dict[str, str]:
        await db.execute(text("select 1"))
        return {"status": "ok"}

    app.include_router(auth_router)
    app.include_router(admin_users_router)
    app.include_router(admin_sources_router)
    app.include_router(admin_jobs_router)
    app.include_router(admin_candidates_router)
    app.include_router(admin_overview_router)
    app.include_router(admin_topics_router)
    app.include_router(admin_concepts_router)
    app.include_router(admin_questions_router)
    app.include_router(admin_exams_router)
    app.include_router(user_topics_router)
    app.include_router(user_study_router)
    app.include_router(user_insights_router)
    app.include_router(user_exams_router)
    app.include_router(user_library_router)
    return app
