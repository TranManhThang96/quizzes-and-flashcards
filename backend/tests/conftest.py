import os
from collections.abc import AsyncIterator, Awaitable, Callable
from pathlib import Path
from uuid import uuid4

import psycopg
import pytest
import pytest_asyncio
from alembic import command
from alembic.config import Config
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import Settings
from app.content import (
    content_hash,
    content_key,
    default_mastery,
    parse_content,
    question_title,
)
from app.db import make_engine, make_sessionmaker
from app.models import (
    Concept,
    Exam,
    ExamItem,
    GenerationJob,
    Question,
    Source,
    Topic,
    User,
)
from app.text import slugify
from app.users import create_user

TEST_DB_URL = os.environ.get("QUIZZ_TEST_DATABASE_URL", "")
if not TEST_DB_URL:
    # The test database lives in the shared Postgres stack; its random password
    # is in the local .env, so only the Makefile can supply the full URL.
    pytest.exit(
        "QUIZZ_TEST_DATABASE_URL chưa đặt: chạy `make test-backend` "
        "(hoặc export biến này với database kết thúc bằng _test)",
        returncode=2,
    )
ORIGIN = "https://quizz.test"
BACKEND_DIR = Path(__file__).resolve().parents[1]


def _libpq_url() -> str:
    return TEST_DB_URL.replace("+psycopg", "", 1)


@pytest.fixture(scope="session", autouse=True)
def migrated_database() -> None:
    """Recreate the schema from the real migrations, once per test session."""
    database = make_url(TEST_DB_URL).database or ""
    # This fixture runs `drop schema public cascade`. Refuse anything that is
    # not clearly a throwaway database so a wrong env var cannot wipe real data.
    if not database.endswith("_test"):
        pytest.exit(
            f"Refusing to run: test database name must end with '_test', got '{database}'",
            returncode=2,
        )
    with psycopg.connect(_libpq_url(), autocommit=True) as conn:
        conn.execute("drop schema public cascade")
        conn.execute("create schema public")
    os.environ["QUIZZ_DATABASE_URL"] = TEST_DB_URL
    command.upgrade(Config(str(BACKEND_DIR / "alembic.ini")), "head")


@pytest.fixture(autouse=True)
def clean_db(migrated_database: None) -> None:
    """Empty every table except alembic_version before each test."""
    with psycopg.connect(_libpq_url(), autocommit=True) as conn:
        tables = [
            row[0]
            for row in conn.execute(
                "select quote_ident(tablename) from pg_tables "
                "where schemaname = 'public' and tablename <> 'alembic_version'"
            )
        ]
        if tables:
            conn.execute(f"truncate {', '.join(tables)} restart identity cascade")


@pytest.fixture
def settings() -> Settings:
    return Settings(
        database_url=TEST_DB_URL,
        app_origin=ORIGIN,
        environment="prod",
        generation_enabled=False,
    )


@pytest_asyncio.fixture
async def sessionmaker(
    settings: Settings,
) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = make_engine(settings.database_url)
    yield make_sessionmaker(engine)
    await engine.dispose()


@pytest_asyncio.fixture
async def db(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> AsyncIterator[AsyncSession]:
    async with sessionmaker() as session:
        yield session


@pytest_asyncio.fixture
async def app(settings: Settings, clean_db: None) -> AsyncIterator[FastAPI]:
    from app.main import create_app

    application = create_app(settings)
    yield application
    await application.state.engine.dispose()


@pytest_asyncio.fixture
async def client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url=ORIGIN,
        headers={"origin": ORIGIN},
    ) as c:
        yield c


@pytest_asyncio.fixture
async def other_client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    """A second browser: separate cookie jar, same app."""
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url=ORIGIN,
        headers={"origin": ORIGIN},
    ) as c:
        yield c


@pytest_asyncio.fixture
async def make_user(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> Callable[..., Awaitable[User]]:
    async def _make(
        username: str = "alice", password: str = "correct-horse", role: str = "user"
    ) -> User:
        async with sessionmaker() as session:
            user = await create_user(
                session, username=username, password=password, role=role
            )
            await session.commit()
            return user

    return _make


async def login(client: AsyncClient, username: str, password: str) -> Response:
    return await client.post(
        "/api/auth/login", json={"username": username, "password": password}
    )


async def _make_user_for_login(
    app: FastAPI, username: str, password: str, *, role: str = "user"
) -> None:
    async with app.state.sessionmaker() as session:
        await create_user(session, username=username, password=password, role=role)
        await session.commit()


@pytest_asyncio.fixture
async def admin_client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    await _make_user_for_login(app, "root", "correct-horse", role="admin")
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url=ORIGIN,
        headers={"origin": ORIGIN},
    ) as client:
        response = await login(client, "root", "correct-horse")
        assert response.status_code == 200
        yield client


@pytest_asyncio.fixture
async def user_client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    await _make_user_for_login(app, "reader", "correct-horse")
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url=ORIGIN,
        headers={"origin": ORIGIN},
    ) as client:
        response = await login(client, "reader", "correct-horse")
        assert response.status_code == 200
        yield client


@pytest_asyncio.fixture
async def make_topic(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> Callable[..., Awaitable[Topic]]:
    async def _make(name: str = "Topic") -> Topic:
        async with sessionmaker() as session:
            topic = Topic(name=name, slug=f"{slugify(name)}-{uuid4().hex[:8]}")
            session.add(topic)
            await session.commit()
            return topic

    return _make


@pytest_asyncio.fixture
async def make_concept(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> Callable[..., Awaitable[Concept]]:
    async def _make(
        topic_id: int, *, title: str | None = None, summary: str = ""
    ) -> Concept:
        async with sessionmaker() as session:
            concept = Concept(
                topic_id=topic_id,
                title=title or f"Khái niệm {uuid4().hex[:8]}",
                summary=summary,
            )
            session.add(concept)
            await session.commit()
            return concept

    return _make


@pytest_asyncio.fixture
async def make_question(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> Callable[..., Awaitable[Question]]:
    async def _make(
        topic_id: int,
        *,
        concept_id: int | None = None,
        format: str = "flashcard",
        mastery_level: int | None = None,
        level: str = "easy",
        content: dict | None = None,
        status: str = "draft",
    ) -> Question:
        token = uuid4().hex[:8]
        if content is None:
            content = {
                "flashcard": {"front": f"Front {token}", "back": "Back"},
                "vocab": {
                    "word": f"word-{token}",
                    "part_of_speech": "noun",
                    "meaning": "nghĩa",
                    "ipa": "",
                    "examples": [],
                },
                "mcq": {
                    "prompt": f"2 + 2? ({token})",
                    "options": ["3", "4"],
                    "answer": "4",
                    "explanation": "Bốn",
                },
                "true_false": {
                    "prompt": f"2 + 2 = 4? ({token})",
                    "options": ["Đúng", "Sai"],
                    "answer": "Đúng",
                    "explanation": "",
                },
                "short_answer": {
                    "prompt": f"Vì sao? ({token})",
                    "reference_answer": "Vì lãi kép.",
                    "key_points": ["Lãi trên gốc", "Lãi trên lãi"],
                    "explanation": "",
                },
                "scenario": {
                    "situation": f"Bạn vay tiền ({token}).",
                    "prompt": "Số tiền phải trả?",
                    "reference_answer": "121 triệu.",
                    "key_points": ["Lãi kép"],
                    "tradeoffs": ["Lãi đơn"],
                    "explanation": "",
                },
            }[format]
        parsed = parse_content(format, content)
        async with sessionmaker() as session:
            if concept_id is None:
                concept = Concept(
                    topic_id=topic_id,
                    title=question_title(format, parsed.model_dump()),
                    summary="",
                )
                session.add(concept)
                await session.flush()
                concept_id = concept.id
            question = Question(
                topic_id=topic_id,
                concept_id=concept_id,
                format=format,
                mastery_level=mastery_level or default_mastery(format),
                level=level,
                content=parsed.model_dump(),
                content_hash=content_hash(format, parsed),
                content_key=content_key(format, parsed),
                status=status,
            )
            session.add(question)
            await session.commit()
            return question

    return _make


@pytest_asyncio.fixture
async def make_exam(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> Callable[..., Awaitable[Exam]]:
    async def _make(*, title: str, user_id: int, questions: list[int]) -> Exam:
        async with sessionmaker() as session:
            exam = Exam(
                title=title, status="published", build_config=[], created_by=user_id
            )
            session.add(exam)
            await session.flush()
            for position, question_id in enumerate(questions, start=1):
                session.add(
                    ExamItem(
                        exam_id=exam.id, question_id=question_id, position=position
                    )
                )
            await session.commit()
            return exam

    return _make


@pytest_asyncio.fixture
async def make_source(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> Callable[..., Awaitable[Source]]:
    async def _make(
        *,
        text: str = "Lãi kép là lãi tính trên cả gốc lẫn lãi đã cộng dồn.",
        kind: str = "text",
        url: str | None = None,
        user_id: int | None = None,
    ) -> Source:
        async with sessionmaker() as session:
            if user_id is None:
                # Nguồn luôn có người tạo; tạo user riêng để test không phụ
                # thuộc vào việc đã đăng nhập hay chưa.
                user = await create_user(
                    session,
                    username=f"author-{uuid4().hex[:8]}",
                    password="author-password",
                    role="admin",
                )
                await session.flush()
                user_id = user.id
            source = Source(kind=kind, text=text, url=url, created_by=user_id)
            session.add(source)
            await session.commit()
            return source

    return _make


@pytest_asyncio.fixture
async def make_job(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> Callable[..., Awaitable[GenerationJob]]:
    async def _make(
        *,
        source_id: int,
        topic_id: int,
        params: dict | None = None,
        status: str = "queued",
    ) -> GenerationJob:
        async with sessionmaker() as session:
            user = await create_user(
                session,
                username=f"job-{uuid4().hex[:8]}",
                password="job-password",
                role="admin",
            )
            await session.flush()
            job = GenerationJob(
                source_id=source_id,
                topic_id=topic_id,
                params=params
                or {"kind": "flashcard", "levels": [{"level": "easy", "count": 1}]},
                status=status,
                created_by=user.id,
            )
            session.add(job)
            await session.commit()
            return job

    return _make
