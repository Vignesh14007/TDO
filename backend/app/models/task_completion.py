from sqlalchemy import Column, Integer, Date, DateTime, ForeignKey, Index, UniqueConstraint
from sqlalchemy.orm import relationship
from app.core.database import Base


class TaskCompletion(Base):
    """One completed occurrence of a recurring task."""

    __tablename__ = "task_completions"
    __table_args__ = (
        UniqueConstraint("task_id", "occurrence_date", name="uq_task_completions_task_id_occurrence_date"),
        Index("ix_task_completions_user_id_occurrence_date", "user_id", "occurrence_date"),
    )

    id = Column(Integer, primary_key=True, index=True)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    occurrence_date = Column(Date, nullable=False)
    completed_at = Column(DateTime(timezone=True), nullable=False)
    actual_minutes = Column(Integer, nullable=True)  # actual time spent on this occurrence

    task = relationship("Task", back_populates="completions")
