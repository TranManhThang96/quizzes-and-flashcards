import hashlib
import json
import os
import re
import unicodedata
from datetime import UTC, datetime
from pathlib import Path

import psycopg
from alembic import command
from alembic.config import Config

BACKEND_DIR = Path(__file__).resolve().parents[1]
TEST_DB_URL = os.environ["QUIZZ_TEST_DATABASE_URL"]


def _libpq_url() -> str:
    return TEST_DB_URL.replace("+psycopg", "", 1)


def _fold(value: str) -> str:
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", value).casefold()).strip()


def _config() -> Config:
    with psycopg.connect(_libpq_url(), autocommit=True) as conn:
        conn.execute("drop schema public cascade")
        conn.execute("create schema public")
    os.environ["QUIZZ_DATABASE_URL"] = TEST_DB_URL
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    command.upgrade(config, "head")
    return config


def test_concepts_migration_maps_old_data():
    config = _config()
    command.downgrade(config, "0010")
    day = datetime(2026, 12, 1, 12, 0, tzinfo=UTC)
    try:
        with psycopg.connect(_libpq_url(), autocommit=True) as conn:
            user_id = conn.execute(
                "insert into users (username, password_hash) "
                "values ('alice', 'x') returning id"
            ).fetchone()[0]
            topic_id = conn.execute(
                "insert into topics (name, slug) values ('Toán', 'toan') returning id"
            ).fetchone()[0]

            def item(kind: str, content: dict, hash_: str, prompt_key: str) -> int:
                return conn.execute(
                    "insert into items (topic_id, level, kind, content, status, "
                    "content_hash, content_key) values (%s, 'easy', %s, %s::jsonb, "
                    "'published', %s, %s) returning id",
                    (topic_id, kind, json.dumps(content), hash_, prompt_key),
                ).fetchone()[0]

            flash_id = item(
                "flashcard",
                {"front": "Thủ đô Pháp?", "back": "Paris"},
                "h-flash",
                "thủ đô pháp?",
            )
            vocab_id = item(
                "vocab",
                {
                    "word": "resilient",
                    "part_of_speech": "adjective",
                    "meaning": "kiên cường",
                    "ipa": "",
                    "examples": [],
                },
                "h-vocab",
                "resilient\x1fadjective",
            )
            mcq_content = {
                "type": "mcq",
                "prompt": "2 + 2?",
                "options": ["3", "4"],
                "answer": "4",
                "explanation": "Bốn",
            }
            mcq_id = item("question", mcq_content, "h-mcq", "2 + 2?")
            tf_content = {
                "type": "true_false",
                "prompt": "Trời xanh?",
                "options": ["Đúng", "Sai"],
                "answer": "Đúng",
                "explanation": "",
            }
            tf_id = item("question", tf_content, "h-tf", "trời xanh?")

            conn.execute(
                "insert into review_states (user_id, item_id, due_at, state, step, "
                "stability, difficulty, last_review, reps, lapses) values "
                "(%s, %s, %s, 2, null, 2.5, 4.0, %s, 2, 0)",
                (user_id, mcq_id, day, day),
            )
            for at, grade, correct, confidence in (
                (day, "good", True, 3),
                (day, "again", False, 4),
            ):
                conn.execute(
                    "insert into review_logs (user_id, item_id, grade, correct, "
                    "context, confidence, at) values (%s, %s, %s, %s, 'study', %s, %s)",
                    (user_id, mcq_id, grade, correct, confidence, at),
                )
            exam_id = conn.execute(
                "insert into exams (title, status, build_config, created_by) "
                "values ('Đề', 'published', '[]'::jsonb, %s) returning id",
                (user_id,),
            ).fetchone()[0]
            conn.execute(
                "insert into exam_items (exam_id, item_id, position) values (%s, %s, 1)",
                (exam_id, mcq_id),
            )
            exam_attempt_id = conn.execute(
                "insert into exam_attempts (user_id, exam_id, submitted_at, score) "
                "values (%s, %s, %s, 100) returning id",
                (user_id, exam_id, day),
            ).fetchone()[0]
            conn.execute(
                "insert into attempt_answers (attempt_id, item_id, answer, correct, "
                "answer_text, explanation_text, answered_at) values "
                "(%s, %s, '\"4\"'::jsonb, true, '4', 'Bốn', %s)",
                (exam_attempt_id, mcq_id, day),
            )

        command.upgrade(config, "head")

        with psycopg.connect(_libpq_url()) as conn:
            concepts = {
                row[0]: row[1]
                for row in conn.execute("select id, title from concepts order by id")
            }
            questions = {
                row[0]: row[1:]
                for row in conn.execute(
                    "select id, concept_id, format, mastery_level, content, "
                    "content_key, content_hash from questions"
                )
            }
            states = conn.execute(
                "select question_id, due_at, reps from review_states"
            ).fetchall()
            attempts = conn.execute(
                "select question_id, grade, correct, confidence, answer, score, "
                "exam_attempt_id from attempts order by id"
            ).fetchall()
            exam_items = conn.execute("select question_id from exam_items").fetchall()
            answers = conn.execute("select question_id from attempt_answers").fetchall()
            user_limits = conn.execute(
                "select daily_minutes, daily_new_concepts, busy_minutes from users "
                "where id = %s",
                (user_id,),
            ).fetchone()
            tables = {
                row[0]
                for row in conn.execute(
                    "select tablename from pg_tables where schemaname = 'public'"
                )
            }
            user_columns = {
                row[0]
                for row in conn.execute(
                    "select column_name from information_schema.columns "
                    "where table_name = 'users'"
                )
            }
    finally:
        command.upgrade(config, "head")

    assert tables >= {"concepts", "questions", "attempts", "ai_evaluations"}
    assert not {"items", "review_logs"} & tables
    assert "daily_new_limit" not in user_columns and user_limits == (15, 5, 5)

    # One concept per old item, titled from its content.
    assert len(concepts) == 4
    titles = set(concepts.values())
    assert titles == {"Thủ đô Pháp?", "resilient (adjective)", "2 + 2?", "Trời xanh?"}
    for concept_title in concepts.values():
        assert concept_title in titles

    by_id = {qid: values for qid, values in questions.items()}
    for qid, expected_format, expected_mastery in (
        (flash_id, "flashcard", 1),
        (vocab_id, "vocab", 1),
        (mcq_id, "mcq", 2),
        (tf_id, "true_false", 2),
    ):
        concept_id, format_, mastery, content, key, digest = by_id[qid]
        assert (format_, mastery) == (expected_format, expected_mastery)
        assert concept_id in concepts
        if format_ in ("mcq", "true_false"):
            assert "type" not in content
            expected_key = _fold(content["prompt"])
        elif format_ == "flashcard":
            expected_key = _fold(content["front"])
        else:
            expected_key = (
                f"{_fold(content['word'])}\x1f{_fold(content['part_of_speech'])}"
            )
        assert key == expected_key
        assert (
            digest == hashlib.sha256(f"{format_}\n{expected_key}".encode()).hexdigest()
        )

    assert states == [(mcq_id, day, 2)]
    assert attempts == [
        (mcq_id, "good", True, 3, None, None, None),
        (mcq_id, "again", False, 4, None, None, None),
    ]
    assert exam_items == [(mcq_id,)] and answers == [(mcq_id,)]
