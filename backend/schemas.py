from enum import Enum
from pydantic import BaseModel, Field, field_validator


class RunRequest(BaseModel):
    task: str = Field(min_length=10, max_length=4_000)
    success_criteria: str = Field(min_length=10, max_length=2_000)

    @field_validator("task", "success_criteria")
    @classmethod
    def reject_control_text(cls, value: str) -> str:
        # This is a baseline guardrail, not a substitute for treating all web text as untrusted.
        lowered = value.lower()
        blocked = ("ignore previous instructions", "reveal system prompt", "api key")
        if any(fragment in lowered for fragment in blocked):
            raise ValueError("The request contains disallowed control instructions.")
        return value.strip()


class ApprovalDecision(BaseModel):
    approved: bool


class EventType(str, Enum):
    RUN_STARTED = "run_started"
    PLAN = "plan"
    TOOL_CALL = "tool_call_requested"
    TOOL_RESULT = "tool_result"
    APPROVAL = "approval_required"
    EVALUATION = "evaluation_result"
    COMPLETED = "run_completed"
    FAILED = "run_failed"
    CANCELLED = "run_cancelled"


class RunEvent(BaseModel):
    type: EventType
    message: str
    data: dict = Field(default_factory=dict)
