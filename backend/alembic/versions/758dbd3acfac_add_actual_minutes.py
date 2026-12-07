"""add actual_minutes to tasks and task_completions

Actual time spent, in minutes: on tasks for one-off tasks, on task_completions
for each completed occurrence of a recurring task. Both nullable; existing rows
stay null (no time recorded).

Revision ID: 758dbd3acfac
Revises: e3c76f436959
Create Date: 2026-12-07 13:58:03.782510

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '758dbd3acfac'
down_revision: Union[str, Sequence[str], None] = 'e3c76f436959'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('tasks', sa.Column('actual_minutes', sa.Integer(), nullable=True))
    op.add_column('task_completions', sa.Column('actual_minutes', sa.Integer(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('task_completions', 'actual_minutes')
    op.drop_column('tasks', 'actual_minutes')
