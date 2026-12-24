"""review log confidence

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-23

Adds the self-reported confidence (1 Không biết .. 4 Hoàn toàn chắc chắn) to
every review log. Existing rows and exam submissions stay NULL: they are left
out of confidence statistics rather than guessed.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0010"
down_revision: Union[str, Sequence[str], None] = "0009"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "review_logs",
        sa.Column("confidence", sa.SmallInteger(), nullable=True),
    )
    op.create_check_constraint(
        op.f("ck_review_logs_confidence"),
        "review_logs",
        "confidence between 1 and 4",
    )


def downgrade() -> None:
    op.drop_constraint(
        op.f("ck_review_logs_confidence"), "review_logs", type_="check"
    )
    op.drop_column("review_logs", "confidence")
