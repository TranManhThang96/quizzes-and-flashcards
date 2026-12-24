import hashlib
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, ValidationInfo, model_validator

from app.text import fold, normalize_ws

Level = Literal["easy", "medium", "hard", "expert"]
Format = Literal["flashcard", "vocab", "mcq", "true_false", "short_answer", "scenario"]
QuestionStatus = Literal["draft", "published", "archived"]
MasteryLevel = Literal[1, 2, 3, 4]

OPEN_FORMATS: tuple[Format, ...] = ("short_answer", "scenario")
CHOICE_FORMATS: tuple[Format, ...] = ("mcq", "true_false")
FORMATS: tuple[Format, ...] = (
    "flashcard",
    "vocab",
    "mcq",
    "true_false",
    "short_answer",
    "scenario",
)

# One "point" is short enough to be shown as a bullet in the rubric.
Point = Annotated[str, Field(min_length=1, max_length=500)]


class FlashcardContent(BaseModel):
    front: str = Field(min_length=1, max_length=2000)
    back: str = Field(min_length=1, max_length=4000)


class VocabContent(BaseModel):
    word: str = Field(min_length=1, max_length=200)
    part_of_speech: str = Field(min_length=1, max_length=40)
    meaning: str = Field(min_length=1, max_length=2000)
    ipa: str = Field(default="", max_length=200)
    examples: list[str] = Field(default_factory=list, max_length=10)


class ChoiceContent(BaseModel):
    prompt: str = Field(min_length=1, max_length=2000)
    options: list[str] = Field(min_length=2, max_length=8)
    answer: str = Field(min_length=1, max_length=2000)
    explanation: str = Field(default="", max_length=4000)

    @model_validator(mode="after")
    def _options_are_consistent(self, info: ValidationInfo) -> "ChoiceContent":
        if (
            info.context
            and info.context.get("format") == "true_false"
            and len(self.options) != 2
        ):
            raise ValueError("true_false questions need exactly two options")
        if len(set(self.options)) != len(self.options):
            raise ValueError("options must be unique")
        if self.answer not in self.options:
            raise ValueError("answer must be one of the options")
        return self


class ShortAnswerContent(BaseModel):
    prompt: str = Field(min_length=1, max_length=2000)
    reference_answer: str = Field(min_length=1, max_length=4000)
    key_points: list[Point] = Field(min_length=1, max_length=10)
    explanation: str = Field(default="", max_length=4000)

    @model_validator(mode="after")
    def _points_are_not_blank(self) -> "ShortAnswerContent":
        if any(not point.strip() for point in self.key_points):
            raise ValueError("key_points must not contain blank entries")
        return self


class ScenarioContent(ShortAnswerContent):
    situation: str = Field(min_length=1, max_length=4000)
    tradeoffs: list[Point] = Field(default_factory=list, max_length=10)


Content = (
    FlashcardContent
    | VocabContent
    | ChoiceContent
    | ShortAnswerContent
    | ScenarioContent
)

_SCHEMAS: dict[str, type[BaseModel]] = {
    "flashcard": FlashcardContent,
    "vocab": VocabContent,
    "mcq": ChoiceContent,
    "true_false": ChoiceContent,
    "short_answer": ShortAnswerContent,
    "scenario": ScenarioContent,
}

_PUBLIC_FIELDS: dict[str, tuple[str, ...]] = {
    "flashcard": ("front",),
    "vocab": ("word", "part_of_speech"),
    "mcq": ("prompt", "options"),
    "true_false": ("prompt", "options"),
    "short_answer": ("prompt",),
    "scenario": ("situation", "prompt"),
}

_MASTERY: dict[str, int] = {
    "flashcard": 1,
    "vocab": 1,
    "mcq": 2,
    "true_false": 2,
    "short_answer": 3,
    "scenario": 4,
}


def parse_content(format: str, raw: dict[str, Any]) -> Content:
    """Validate one question payload against its format's schema."""
    try:
        schema = _SCHEMAS[format]
    except KeyError as exc:
        raise ValueError(f"Unknown format: {format}") from exc
    return schema.model_validate(raw, context={"format": format})  # type: ignore[return-value]


def content_key(format: str, content: Content) -> str:
    if format == "flashcard":
        assert isinstance(content, FlashcardContent)
        return fold(content.front)
    if format == "vocab":
        assert isinstance(content, VocabContent)
        return f"{fold(content.word)}\x1f{fold(content.part_of_speech)}"
    if format == "scenario":
        assert isinstance(content, ScenarioContent)
        return f"{fold(content.situation)}\x1f{fold(content.prompt)}"
    assert isinstance(content, (ChoiceContent, ShortAnswerContent))
    return fold(content.prompt)


def content_hash(format: str, content: Content) -> str:
    return hashlib.sha256(
        f"{format}\n{content_key(format, content)}".encode()
    ).hexdigest()


def public_content(format: str, content: dict[str, Any]) -> dict[str, Any]:
    """Only the side shown before the learner answers; never answers or notes."""
    return {field: content.get(field) for field in _PUBLIC_FIELDS[format]}


def question_title(format: str, content: dict[str, Any]) -> str:
    """One line that names a question/concept; at most 200 characters."""
    if format == "flashcard":
        raw = str(content.get("front", ""))
    elif format == "vocab":
        raw = f"{content.get('word', '')} ({content.get('part_of_speech', '')})"
    else:
        raw = str(content.get("prompt", ""))
    return normalize_ws(raw)[:200]


def legacy_format(kind: str, content: dict[str, Any]) -> Format:
    if kind == "flashcard":
        return "flashcard"
    if kind == "vocab":
        return "vocab"
    if kind == "question":
        return "true_false" if content.get("type") == "true_false" else "mcq"
    raise ValueError(f"Unknown legacy kind: {kind}")


def default_mastery(format: str) -> int:
    return _MASTERY[format]
