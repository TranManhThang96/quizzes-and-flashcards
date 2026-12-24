"""Operator commands. Run inside the api container:

docker compose exec api python -m app.cli create-admin --username root
"""

import argparse
import asyncio
import getpass
import os
import sys

from app.config import Settings
from app.db import make_engine, make_sessionmaker
from app.users import (
    MAX_PASSWORD_LENGTH,
    MIN_PASSWORD_LENGTH,
    UsernameTaken,
    create_user,
    normalize_username,
)


async def backfill_embeddings(settings: Settings, limit: int) -> int:
    from sqlalchemy import select

    from app.embeddings import EmbeddingError, OpenAiEmbeddings
    from app.models import Question

    if not settings.embedding_model:
        print("QUIZZ_EMBEDDING_MODEL chưa đặt", file=sys.stderr)
        return 1
    embedder = OpenAiEmbeddings(settings)
    engine = make_engine(settings.database_url)
    try:
        async with make_sessionmaker(engine)() as session:
            questions = list(
                (
                    await session.execute(
                        select(Question)
                        .where(Question.embedding.is_(None))
                        .limit(limit)
                    )
                ).scalars()
            )
            for start in range(0, len(questions), 64):
                batch = questions[start : start + 64]
                try:
                    vectors = await embedder.embed(
                        [question.content_key for question in batch]
                    )
                except EmbeddingError as exc:
                    print(f"Backfill dừng: {exc}", file=sys.stderr)
                    return 1
                for question, vector in zip(batch, vectors, strict=True):
                    question.embedding = vector
            await session.commit()
    finally:
        await engine.dispose()
    print(f"Đã tính embedding cho {len(questions)} câu")
    return 0


async def create_admin(settings: Settings, username: str, password: str) -> None:
    engine = make_engine(settings.database_url)
    try:
        async with make_sessionmaker(engine)() as session:
            await create_user(
                session, username=username, password=password, role="admin"
            )
            await session.commit()
    finally:
        await engine.dispose()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="app.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    admin = sub.add_parser("create-admin", help="Create an administrator account")
    admin.add_argument("--username", required=True)
    backfill = sub.add_parser(
        "backfill-embeddings", help="Fill missing item embeddings"
    )
    backfill.add_argument("--limit", type=int, default=500)
    args = parser.parse_args(argv)

    # Same normalisation the login endpoint applies, so the stored name is
    # the one the admin can actually type at the login form.
    try:
        username = normalize_username(args.username)
    except ValueError as exc:
        print(exc, file=sys.stderr)
        return 1

    password = os.environ.get("QUIZZ_ADMIN_PASSWORD") or getpass.getpass("Password: ")
    if not MIN_PASSWORD_LENGTH <= len(password) <= MAX_PASSWORD_LENGTH:
        print(
            f"Password must be {MIN_PASSWORD_LENGTH}-{MAX_PASSWORD_LENGTH} characters",
            file=sys.stderr,
        )
        return 1
    if args.command == "backfill-embeddings":
        return asyncio.run(backfill_embeddings(Settings(), args.limit))

    try:
        asyncio.run(create_admin(Settings(), username, password))
    except UsernameTaken:
        print(f"Username '{username}' already exists", file=sys.stderr)
        return 1
    print(f"Created admin '{username}'")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
