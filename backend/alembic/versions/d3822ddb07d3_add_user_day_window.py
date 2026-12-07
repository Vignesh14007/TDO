"""add user day window

The user's planning day, in minutes since local midnight. Existing users get
06:00 .. 24:00 through the server defaults.

Revision ID: d3822ddb07d3
Revises: 758dbd3acfac
Create Date: 2026-12-07 14:04:41.845456

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'd3822ddb07d3'
down_revision: Union[str, Sequence[str], None] = '758dbd3acfac'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('users', sa.Column('day_start_minute', sa.Integer(), server_default='360', nullable=False))
    op.add_column('users', sa.Column('day_end_minute', sa.Integer(), server_default='1440', nullable=False))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('users', 'day_end_minute')
    op.drop_column('users', 'day_start_minute')
