import hashlib

import pytest
from pydantic import ValidationError

from app.content import (
    CHOICE_FORMATS,
    FORMATS,
    OPEN_FORMATS,
    content_hash,
    content_key,
    default_mastery,
    legacy_format,
    parse_content,
    public_content,
    question_title,
)
from app.text import fold

FLASHCARD = {"front": "Thủ đô Pháp?", "back": "Paris"}
VOCAB = {
    "word": "resilient",
    "part_of_speech": "adjective",
    "meaning": "kiên cường",
    "ipa": "/rɪˈzɪliənt/",
    "examples": ["She is resilient."],
}
MCQ = {"prompt": "2 + 2?", "options": ["3", "4"], "answer": "4", "explanation": "Bốn"}
TF = {
    "prompt": "2 + 2 = 4?",
    "options": ["Đúng", "Sai"],
    "answer": "Đúng",
    "explanation": "",
}
SHORT = {
    "prompt": "Vì sao lãi kép tăng nhanh?",
    "reference_answer": "Vì lãi được tính trên cả gốc lẫn lãi cũ.",
    "key_points": ["Lãi trên gốc", "Lãi trên lãi cũ"],
    "explanation": "",
}
SCENARIO = {
    "situation": "Bạn vay 100 triệu lãi 10%/năm, không trả trong 2 năm.",
    "prompt": "Số tiền phải trả sau 2 năm?",
    "reference_answer": "121 triệu nếu lãi kép hằng năm.",
    "key_points": ["Lãi kép", "Thời hạn 2 năm"],
    "tradeoffs": ["Lãi đơn cho 120 triệu"],
    "explanation": "",
}


def test_the_six_formats_and_groups_match_the_spec():
    assert FORMATS == (
        "flashcard",
        "vocab",
        "mcq",
        "true_false",
        "short_answer",
        "scenario",
    )
    assert OPEN_FORMATS == ("short_answer", "scenario")
    assert CHOICE_FORMATS == ("mcq", "true_false")
    assert [default_mastery(f) for f in FORMATS] == [1, 1, 2, 2, 3, 4]


@pytest.mark.parametrize(
    ("format_", "raw"),
    [
        ("flashcard", FLASHCARD),
        ("vocab", VOCAB),
        ("mcq", MCQ),
        ("true_false", TF),
        ("short_answer", SHORT),
        ("scenario", SCENARIO),
    ],
)
def test_each_format_parses_and_keeps_its_fields(format_, raw):
    parsed = parse_content(format_, raw)
    assert parsed.model_dump() == raw


@pytest.mark.parametrize(
    ("format_", "raw"),
    [
        ("flashcard", {"front": "", "back": "b"}),
        ("mcq", {"prompt": "p", "options": ["4"], "answer": "4"}),
        ("mcq", {"prompt": "p", "options": ["4", "4"], "answer": "4"}),
        ("mcq", {"prompt": "p", "options": ["3", "4"], "answer": "5"}),
        (
            "true_false",
            {"prompt": "p", "options": ["Đúng", "Sai", "Không rõ"], "answer": "Đúng"},
        ),
        ("short_answer", {**SHORT, "key_points": []}),
        ("short_answer", {**SHORT, "key_points": [""]}),
        ("short_answer", {**SHORT, "key_points": ["x" * 501]}),
        ("short_answer", {**SHORT, "key_points": [f"điểm {i}" for i in range(11)]}),
        ("scenario", {**SCENARIO, "tradeoffs": [f"đánh đổi {i}" for i in range(11)]}),
        ("scenario", {**SCENARIO, "situation": ""}),
    ],
)
def test_invalid_content_is_rejected(format_, raw):
    with pytest.raises(ValidationError):
        parse_content(format_, raw)


def test_true_false_needs_exactly_two_options_while_mcq_can_have_three():
    assert len(parse_content("mcq", {**MCQ, "options": ["3", "4", "5"]}).options) == 3
    with pytest.raises(ValidationError, match="exactly two options"):
        parse_content("true_false", {**TF, "options": ["Đúng", "Sai", "Không rõ"]})


def test_keys_follow_the_format_formula():
    assert content_key("flashcard", parse_content("flashcard", FLASHCARD)) == fold(
        "Thủ đô Pháp?"
    )
    assert content_key("vocab", parse_content("vocab", VOCAB)) == (
        f"{fold('resilient')}\x1f{fold('adjective')}"
    )
    assert content_key("mcq", parse_content("mcq", MCQ)) == fold("2 + 2?")
    assert content_key("true_false", parse_content("true_false", TF)) == fold(
        "2 + 2 = 4?"
    )
    assert content_key("short_answer", parse_content("short_answer", SHORT)) == fold(
        SHORT["prompt"]
    )
    assert content_key("scenario", parse_content("scenario", SCENARIO)) == (
        f"{fold(SCENARIO['situation'])}\x1f{fold(SCENARIO['prompt'])}"
    )


def test_the_same_prompt_in_two_formats_hashes_differently():
    raw = {"prompt": "2 + 2?", "options": ["Đúng", "Sai"], "answer": "Đúng"}
    mcq = parse_content("mcq", raw)
    tf = parse_content("true_false", raw)
    assert content_hash("mcq", mcq) != content_hash("true_false", tf)
    assert (
        content_hash("mcq", mcq)
        == hashlib.sha256(f"mcq\n{fold('2 + 2?')}".encode()).hexdigest()
    )


def test_public_content_hides_answers_for_every_format():
    assert public_content("flashcard", FLASHCARD) == {"front": FLASHCARD["front"]}
    assert public_content("vocab", VOCAB) == {
        "word": "resilient",
        "part_of_speech": "adjective",
    }
    assert public_content("mcq", MCQ) == {
        "prompt": MCQ["prompt"],
        "options": MCQ["options"],
    }
    assert public_content("true_false", TF) == {
        "prompt": TF["prompt"],
        "options": TF["options"],
    }
    assert public_content("short_answer", SHORT) == {"prompt": SHORT["prompt"]}
    assert public_content("scenario", SCENARIO) == {
        "situation": SCENARIO["situation"],
        "prompt": SCENARIO["prompt"],
    }
    leaked = {
        "back",
        "answer",
        "explanation",
        "reference_answer",
        "key_points",
        "tradeoffs",
        "meaning",
    }
    for format_, raw in (
        ("flashcard", FLASHCARD),
        ("vocab", VOCAB),
        ("mcq", MCQ),
        ("true_false", TF),
        ("short_answer", SHORT),
        ("scenario", SCENARIO),
    ):
        assert not leaked & set(public_content(format_, raw))


def test_question_title_is_a_single_line_of_at_most_200_chars():
    assert question_title("flashcard", FLASHCARD) == "Thủ đô Pháp?"
    assert question_title("vocab", VOCAB) == "resilient (adjective)"
    assert question_title("mcq", MCQ) == "2 + 2?"
    assert question_title("scenario", SCENARIO) == SCENARIO["prompt"]
    long_prompt = "  Câu   dài " + "x" * 300
    title = question_title("short_answer", {"prompt": long_prompt})
    assert len(title) == 200 and "  " not in title


def test_legacy_format_maps_kinds_and_content_type():
    assert legacy_format("flashcard", FLASHCARD) == "flashcard"
    assert legacy_format("vocab", VOCAB) == "vocab"
    assert legacy_format("question", {"type": "mcq"}) == "mcq"
    assert legacy_format("question", {"type": "true_false"}) == "true_false"
    with pytest.raises(ValueError):
        legacy_format("podcast", {})
