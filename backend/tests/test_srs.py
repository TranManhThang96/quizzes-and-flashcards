from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from fsrs import Scheduler

from app.srs import SrsState, new_state, schedule

NOW = datetime(2026, 11, 3, 12, 0, tzinfo=UTC)
# Same configuration as the app, minus fuzzing, so intervals are exact.
EXACT = Scheduler(learning_steps=(), relearning_steps=(), enable_fuzzing=False)


def test_a_new_state_is_learning_and_due_now():
    state = new_state(NOW)

    assert (state.state, state.step, state.stability, state.difficulty) == (
        1,
        0,
        None,
        None,
    )
    assert (state.last_review, state.reps, state.lapses) == (None, 0, 0)
    assert state.due_at == NOW


@pytest.mark.parametrize(
    ("grade", "days"), [("again", 1), ("hard", 1), ("good", 2), ("easy", 8)]
)
def test_a_first_review_goes_straight_to_review_in_whole_days(grade, days):
    updated = schedule(new_state(NOW), grade, NOW, scheduler=EXACT)

    assert updated.state == 2 and updated.step is None
    assert updated.due_at == NOW + timedelta(days=days)
    assert updated.last_review == NOW
    assert updated.reps == 1


def test_good_on_time_grows_the_interval():
    first = schedule(new_state(NOW), "good", NOW, scheduler=EXACT)
    second = schedule(first, "good", first.due_at, scheduler=EXACT)

    assert second.due_at - first.due_at == timedelta(days=11)
    assert second.stability is not None and first.stability is not None
    assert second.stability > first.stability


def test_again_on_a_review_card_comes_back_tomorrow_and_counts_a_lapse():
    first = schedule(new_state(NOW), "good", NOW, scheduler=EXACT)
    lapsed = schedule(first, "again", first.due_at, scheduler=EXACT)

    assert lapsed.state == 2
    assert lapsed.due_at == first.due_at + timedelta(days=1)
    assert (lapsed.reps, lapsed.lapses) == (2, 1)
    assert lapsed.stability is not None and first.stability is not None
    assert lapsed.stability < first.stability


def test_a_local_time_from_the_database_is_accepted():
    hcm = ZoneInfo("Asia/Ho_Chi_Minh")
    local_now = NOW.astimezone(hcm)

    first = schedule(new_state(local_now), "good", local_now, scheduler=EXACT)
    second = schedule(first, "good", first.due_at.astimezone(hcm), scheduler=EXACT)

    assert second.due_at == first.due_at + timedelta(days=11)


def test_a_row_without_history_reviews_like_a_new_card():
    # What a row created with only due_at (column defaults) turns into.
    bare = SrsState(due_at=NOW - timedelta(hours=1))

    updated = schedule(bare, "good", NOW, scheduler=EXACT)

    assert updated.due_at == NOW + timedelta(days=2)


def test_a_second_review_the_same_day_still_schedules_at_least_a_day_out():
    first = schedule(new_state(NOW), "good", NOW, scheduler=EXACT)
    later = NOW + timedelta(minutes=5)

    repeat = schedule(first, "good", later, scheduler=EXACT)

    assert repeat.due_at - later >= timedelta(days=1)


def test_the_app_scheduler_has_no_learning_steps():
    # The library default would bring a failed new card back after 1 minute.
    updated = schedule(new_state(NOW), "again", NOW)

    assert updated.due_at == NOW + timedelta(days=1)
