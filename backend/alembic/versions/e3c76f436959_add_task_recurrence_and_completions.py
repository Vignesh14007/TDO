"""add task recurrence and completions

Recurring tasks store their rule on tasks (recurrence, recurrence_days,
recurrence_end_date); completed occurrences go in task_completions.
Existing rows become recurrence = 'none' through the server default.

Revision ID: e3c76f436959
Revises: 6b4dd3fcf321
Create Date: 2026-12-06 18:51:54.738805

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'e3c76f436959'
down_revision: Union[str, Sequence[str], None] = '6b4dd3fcf321'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('tasks', sa.Column('recurrence', sa.String(length=10), server_default='none', nullable=False))
    op.add_column('tasks', sa.Column('recurrence_days', sa.Integer(), nullable=True))
    op.add_column('tasks', sa.Column('recurrence_end_date', sa.Date(), nullable=True))

    op.create_table(
        'task_completions',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('task_id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('occurrence_date', sa.Date(), nullable=False),
        sa.Column('completed_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['task_id'], ['tasks.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('task_id', 'occurrence_date', name='uq_task_completions_task_id_occurrence_date'),
    )
    op.create_index(op.f('ix_task_completions_id'), 'task_completions', ['id'], unique=False)
    op.create_index(op.f('ix_task_completions_task_id'), 'task_completions', ['task_id'], unique=False)
    op.create_index(op.f('ix_task_completions_user_id'), 'task_completions', ['user_id'], unique=False)
    op.create_index(
        'ix_task_completions_user_id_occurrence_date', 'task_completions', ['user_id', 'occurrence_date'], unique=False
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index('ix_task_completions_user_id_occurrence_date', table_name='task_completions')
    op.drop_index(op.f('ix_task_completions_user_id'), table_name='task_completions')
    op.drop_index(op.f('ix_task_completions_task_id'), table_name='task_completions')
    op.drop_index(op.f('ix_task_completions_id'), table_name='task_completions')
    op.drop_table('task_completions')

    op.drop_column('tasks', 'recurrence_end_date')
    op.drop_column('tasks', 'recurrence_days')
    op.drop_column('tasks', 'recurrence')
