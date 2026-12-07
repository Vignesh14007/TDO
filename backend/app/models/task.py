from sqlalchemy import Column, Integer, String, Text, Date, DateTime, ForeignKey, Index, func
from sqlalchemy.orm import relationship
from app.core.database import Base


class Task(Base):
    __tablename__ = "tasks"
    __table_args__ = (Index("ix_tasks_user_id_task_date", "user_id", "task_date"),)

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    goal_id = Column(Integer, ForeignKey("goals.id", ondelete="SET NULL"), nullable=True, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    task_date = Column(Date, nullable=False, index=True)
    due_date = Column(Date, nullable=True)
    priority = Column(String(20), default="medium", nullable=False)  # low, medium, high
    category = Column(String(50), default="general", nullable=False)  # work, study, fitness, etc.
    duration = Column(Integer, nullable=True)  # estimated duration in minutes
    status = Column(String(20), default="pending", nullable=False, index=True)  # pending, completed, cancelled
    completed_at = Column(DateTime(timezone=True), nullable=True)
    # Actual time spent, one-off tasks only (recurring occurrences keep it on TaskCompletion).
    actual_minutes = Column(Integer, nullable=True)
    # Recurrence: the rule is stored once; occurrence dates are computed on read.
    # For recurring tasks task_date is the series start date.
    recurrence = Column(String(10), default="none", server_default="none", nullable=False)  # none, daily, weekly
    recurrence_days = Column(Integer, nullable=True)  # weekly only: Mon=1, Tue=2, Wed=4, ... Sun=64
    recurrence_end_date = Column(Date, nullable=True)  # last possible occurrence, inclusive
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    # Relationships
    user = relationship("User", back_populates="tasks")
    goal = relationship("Goal", back_populates="tasks")
    completions = relationship(
        "TaskCompletion",
        back_populates="task",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
