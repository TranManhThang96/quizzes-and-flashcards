from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from app.attempts import record_attempt
from app.models import Attempt, ReviewState, User
from app.planner import build_queue, introduced_concepts_today, wrong_cards
from app.reviews import stats

TZ = ZoneInfo("Asia/Ho_Chi_Minh")
NOW = datetime(2026, 12, 23, 3, 0, tzinfo=UTC)  # 10:00 sáng 23/12 giờ VN


async def _queue(db, user, **kwargs):
    return await build_queue(
        db,
        user=user,
        now=kwargs.pop("now", NOW),
        tz=TZ,
        limit=kwargs.pop("limit", 30),
        **kwargs,
    )


async def test_due_cards_come_first_ordered_by_due_at_and_hide_draft_archived(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    later = await make_question(topic.id, status="published")
    earlier = await make_question(topic.id, status="published")
    draft = await make_question(topic.id, status="draft")
    archived = await make_question(topic.id, status="archived")
    for question, due in (
        (later, NOW - timedelta(hours=1)),
        (earlier, NOW - timedelta(days=1)),
    ):
        db.add(ReviewState(user_id=user.id, question_id=question.id, due_at=due))
    await db.commit()

    cards = await _queue(db, user)

    assert [c.question.id for c in cards] == [earlier.id, later.id]
    assert [c.reason for c in cards] == ["due", "due"]
    assert all(not c.is_new for c in cards)
    assert draft.id not in [c.question.id for c in cards]
    assert archived.id not in [c.question.id for c in cards]


async def test_one_lowest_mastery_question_per_new_concept_with_format_preference(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    concept = await make_question(topic.id, status="published", format="vocab")
    await make_question(
        topic.id,
        concept_id=concept.concept_id,
        status="published",
        format="flashcard",
        mastery_level=1,
    )
    await make_question(
        topic.id,
        concept_id=concept.concept_id,
        status="published",
        format="short_answer",
        mastery_level=3,
    )

    cards = await _queue(db, user)

    assert len(cards) == 1
    card = cards[0]
    assert card.reason == "new_concept" and card.is_new
    assert card.question.concept_id == concept.concept_id
    assert card.question.mastery_level == 1
    assert card.question.format == "flashcard"
    assert card.concept_title


async def test_daily_new_concepts_limits_new_concepts_per_day(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    first = await make_question(topic.id, status="published", format="flashcard")
    await make_question(topic.id, status="published", format="flashcard")
    user = await db.get(User, user.id)
    user.daily_new_concepts = 1
    await db.commit()

    await record_attempt(
        db,
        user_id=user.id,
        question=first,
        context="study",
        confidence=3,
        answer=None,
        now=NOW,
        grade="good",
    )
    await db.commit()

    cards = await _queue(db, user)

    # Only one new concept is allowed today, and the concept just introduced
    # has no other question; the second concept must wait for tomorrow.
    assert cards == []


async def test_an_unseen_question_of_an_introduced_concept_is_next_level(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    flash = await make_question(topic.id, status="published", format="flashcard")
    other = await make_question(
        topic.id,
        concept_id=flash.concept_id,
        status="published",
        format="short_answer",
        mastery_level=3,
    )
    unrelated = await make_question(topic.id, status="published", format="vocab")
    await record_attempt(
        db,
        user_id=user.id,
        question=flash,
        context="study",
        confidence=3,
        answer=None,
        now=NOW,
        grade="good",
    )
    await db.commit()
    user = await db.get(User, user.id)
    user.daily_new_concepts = 0
    await db.commit()

    cards = await _queue(db, user)

    assert [c.question.id for c in cards] == [other.id]
    assert [c.reason for c in cards] == ["next_level"]
    assert unrelated.id not in [c.question.id for c in cards]


async def test_introduced_concepts_today_counts_first_attempts_only(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    yesterday_q = await make_question(topic.id, status="published")
    today_q = await make_question(topic.id, status="published")
    # 23:30 UTC on 22/12 is 06:30 on 23/12 in HCM: still today locally.
    await record_attempt(
        db,
        user_id=user.id,
        question=yesterday_q,
        context="study",
        confidence=3,
        answer=None,
        now=NOW - timedelta(days=1),
        grade="good",
    )
    await record_attempt(
        db,
        user_id=user.id,
        question=today_q,
        context="study",
        confidence=3,
        answer=None,
        now=datetime(2026, 12, 22, 23, 30, tzinfo=UTC),
        grade="good",
    )
    await record_attempt(
        db,
        user_id=user.id,
        question=today_q,
        context="study",
        confidence=3,
        answer=None,
        now=NOW,
        grade="good",
    )
    await db.commit()

    assert await introduced_concepts_today(db, user.id, NOW, TZ) == 1
    assert (
        await introduced_concepts_today(db, user.id, NOW + timedelta(days=1), TZ) == 0
    )


async def test_an_exam_attempt_introduces_a_concept_today(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    exam_q = await make_question(topic.id, status="published", format="mcq")
    db.add(
        Attempt(
            user_id=user.id,
            question_id=exam_q.id,
            context="exam",
            answer="4",
            confidence=None,
            correct=True,
            grade="good",
            at=NOW,
        )
    )
    await db.commit()

    assert await introduced_concepts_today(db, user.id, NOW, TZ) == 1
    assert await _queue(db, user) == []


async def test_a_pending_open_attempt_introduces_the_concept_without_scheduling(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    open_q = await make_question(topic.id, status="published", format="short_answer")
    other = await make_question(
        topic.id,
        concept_id=open_q.concept_id,
        status="published",
        format="scenario",
        mastery_level=4,
    )
    pending = await record_attempt(
        db,
        user_id=user.id,
        question=open_q,
        context="study",
        confidence=3,
        answer="câu trả lời",
        now=NOW,
    )
    await db.commit()

    assert pending.attempt.grade is None
    assert await db.get(ReviewState, (user.id, open_q.id)) is None
    assert await introduced_concepts_today(db, user.id, NOW, TZ) == 1
    cards = await _queue(db, user)
    assert [c.question.id for c in cards] == [other.id]
    assert cards[0].reason == "next_level"


async def test_queue_filters_by_topic_and_level(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    math = await make_topic("Toán")
    english = await make_topic("Anh")
    easy = await make_question(math.id, status="published", level="easy")
    hard = await make_question(english.id, status="published", level="hard")

    assert [c.question.id for c in await _queue(db, user, topic_id=english.id)] == [
        hard.id
    ]
    assert [c.question.id for c in await _queue(db, user, level="easy")] == [easy.id]


async def test_wrong_cards_lists_only_due_lapsed_questions(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    wrong = await make_question(topic.id, status="published")
    clean = await make_question(topic.id, status="published")
    db.add(
        ReviewState(
            user_id=user.id,
            question_id=wrong.id,
            due_at=NOW - timedelta(minutes=1),
            lapses=2,
        )
    )
    db.add(
        ReviewState(
            user_id=user.id,
            question_id=clean.id,
            due_at=NOW - timedelta(minutes=1),
            lapses=0,
        )
    )
    await db.commit()

    cards = await wrong_cards(db, user_id=user.id, now=NOW, limit=30)

    assert [c.question.id for c in cards] == [wrong.id]
    assert cards[0].reason == "due"


async def test_stats_counts_new_remaining_by_concept(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    first = await make_question(topic.id, status="published")
    await record_attempt(
        db,
        user_id=user.id,
        question=first,
        context="study",
        confidence=3,
        answer=None,
        now=NOW,
        grade="good",
    )
    await db.commit()
    user = await db.get(User, user.id)
    user.daily_new_concepts = 2
    await db.commit()

    result = await stats(db, user=user, now=NOW, tz=TZ)

    assert result.new_remaining == 1
    assert result.reviews_today == 1 and result.accuracy_7d == 1.0
