import asyncio
from datetime import UTC, datetime

import pytest

from app.attempts import (
    AttemptAlreadyGraded,
    AttemptNotFound,
    InvalidAttempt,
    confirm_grade,
    latest_evaluation,
    record_attempt,
)
from app.models import Attempt, ReviewState
from app.srs import new_state, schedule

NOW = datetime(2026, 12, 23, 9, 0, tzinfo=UTC)


async def _question(db, make_topic, make_question, *, format="flashcard", **kwargs):
    topic = await make_topic("Toán")
    return await make_question(topic.id, format=format, status="published", **kwargs)


async def test_choice_is_graded_by_the_server_and_schedules(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    question = await _question(db, make_topic, make_question, format="mcq")

    result = await record_attempt(
        db,
        user_id=user.id,
        question=question,
        context="study",
        confidence=3,
        answer="4",
        now=NOW,
    )
    await db.commit()

    assert result.attempt.grade == "good" and result.attempt.correct is True
    assert result.attempt.answer == "4" and result.attempt.score is None
    assert result.attempt.exam_attempt_id is None
    state = await db.get(ReviewState, (user.id, question.id))
    assert state is not None and state.reps == 1 and state.lapses == 0
    assert state.due_at == schedule(new_state(NOW), "good", NOW).due_at


async def test_wrong_choice_is_again_and_counts_a_lapse(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    question = await _question(db, make_topic, make_question, format="true_false")

    result = await record_attempt(
        db,
        user_id=user.id,
        question=question,
        context="study",
        confidence=4,
        answer="Sai",
        now=NOW,
    )
    await db.commit()

    assert result.attempt.grade == "again" and result.attempt.correct is False
    state = await db.get(ReviewState, (user.id, question.id))
    assert state.lapses == 1 and state.reps == 1


async def test_choice_rejects_an_answer_outside_the_options(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    question = await _question(db, make_topic, make_question, format="mcq")

    with pytest.raises(InvalidAttempt):
        await record_attempt(
            db,
            user_id=user.id,
            question=question,
            context="study",
            confidence=3,
            answer="99",
            now=NOW,
        )


async def test_flashcard_requires_a_grade_and_uses_it(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    question = await _question(db, make_topic, make_question, format="flashcard")

    with pytest.raises(InvalidAttempt):
        await record_attempt(
            db,
            user_id=user.id,
            question=question,
            context="study",
            confidence=3,
            answer=None,
            now=NOW,
        )

    result = await record_attempt(
        db,
        user_id=user.id,
        question=question,
        context="wrong_queue",
        confidence=2,
        answer=None,
        now=NOW,
        grade="hard",
    )
    await db.commit()

    assert result.attempt.grade == "hard" and result.attempt.correct is True
    assert result.attempt.answer is None and result.attempt.context == "wrong_queue"
    assert (await db.get(ReviewState, (user.id, question.id))).reps == 1


async def test_open_answer_is_pending_without_schedule(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    question = await _question(db, make_topic, make_question, format="short_answer")

    result = await record_attempt(
        db,
        user_id=user.id,
        question=question,
        context="study",
        confidence=3,
        answer="  Lãi tính trên gốc và lãi cũ.  ",
        now=NOW,
    )
    await db.commit()

    assert result.attempt.grade is None and result.attempt.correct is None
    assert result.attempt.answer == {"text": "Lãi tính trên gốc và lãi cũ."}
    assert result.attempt.score is None
    assert await db.get(ReviewState, (user.id, question.id)) is None


async def test_open_answer_rejects_blank_and_too_long_text(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    question = await _question(db, make_topic, make_question, format="scenario")

    for text in ("   ", "x" * 5001):
        with pytest.raises(InvalidAttempt):
            await record_attempt(
                db,
                user_id=user.id,
                question=question,
                context="study",
                confidence=3,
                answer=text,
                now=NOW,
            )


async def test_confirm_grade_sets_grade_score_and_human_evaluation(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    question = await _question(db, make_topic, make_question, format="scenario")
    pending = await record_attempt(
        db,
        user_id=user.id,
        question=question,
        context="study",
        confidence=3,
        answer="121 triệu",
        now=NOW,
    )
    await db.commit()

    result = await confirm_grade(
        db,
        user_id=user.id,
        attempt_id=pending.attempt.id,
        grade="good",
        score=7.5,
        now=NOW,
    )
    await db.commit()

    assert result.attempt.grade == "good" and result.attempt.correct is True
    assert result.attempt.score == 7.5
    assert result.evaluation is not None
    assert result.evaluation.source == "human" and result.evaluation.total_score == 7.5
    assert result.evaluation.criteria == []
    state = await db.get(ReviewState, (user.id, question.id))
    assert state.reps == 1 and state.lapses == 0
    assert await latest_evaluation(db, pending.attempt.id) == result.evaluation


async def test_confirm_grade_rejects_another_users_attempt(
    db, make_user, make_topic, make_question
):
    owner = await make_user("alice")
    other = await make_user("bob")
    question = await _question(db, make_topic, make_question, format="short_answer")
    pending = await record_attempt(
        db,
        user_id=owner.id,
        question=question,
        context="study",
        confidence=3,
        answer="câu trả lời",
        now=NOW,
    )
    await db.commit()

    with pytest.raises(AttemptNotFound):
        await confirm_grade(
            db,
            user_id=other.id,
            attempt_id=pending.attempt.id,
            grade="good",
            score=None,
            now=NOW,
        )


async def test_confirm_grade_a_second_time_raises(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    question = await _question(db, make_topic, make_question, format="short_answer")
    pending = await record_attempt(
        db,
        user_id=user.id,
        question=question,
        context="study",
        confidence=3,
        answer="câu trả lời",
        now=NOW,
    )
    await db.commit()
    await confirm_grade(
        db,
        user_id=user.id,
        attempt_id=pending.attempt.id,
        grade="good",
        score=None,
        now=NOW,
    )
    await db.commit()

    with pytest.raises(AttemptAlreadyGraded):
        await confirm_grade(
            db,
            user_id=user.id,
            attempt_id=pending.attempt.id,
            grade="again",
            score=2.0,
            now=NOW,
        )


async def test_confirm_grade_is_applied_once_under_concurrency(
    sessionmaker, make_user, make_topic, make_question
):
    async with sessionmaker() as s:
        user = await make_user("alice")
        topic = await make_topic("Toán")
        question = await make_question(
            topic.id, format="short_answer", status="published"
        )
        pending = await record_attempt(
            s,
            user_id=user.id,
            question=question,
            context="study",
            confidence=3,
            answer="câu trả lời",
            now=NOW,
        )
        await s.commit()
        attempt_id = pending.attempt.id

    async def _confirm(grade):
        async with sessionmaker() as s:
            try:
                await confirm_grade(
                    s,
                    user_id=user.id,
                    attempt_id=attempt_id,
                    grade=grade,
                    score=None,
                    now=NOW,
                )
                await s.commit()
                return "ok"
            except AttemptAlreadyGraded:
                await s.rollback()
                return "conflict"

    outcomes = await asyncio.gather(_confirm("good"), _confirm("again"))
    assert sorted(outcomes) == ["conflict", "ok"]
    async with sessionmaker() as s:
        state = await s.get(ReviewState, (user.id, question.id))
        attempt = await s.get(Attempt, attempt_id)
    assert state is not None and state.reps == 1
    assert attempt.grade in ("good", "again")
