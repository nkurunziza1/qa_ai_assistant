from datetime import datetime

from pydantic import BaseModel


class AnalysisResponse(BaseModel):
    id: str
    project_id: str
    commit_sha: str
    commit_message: str = ""
    risk_level: str
    affected_features: list[str]
    ui_navigation_steps: list[str]
    api_test_steps: list[str]
    tester_roadmap: list[str] = []
    guide_offer: str = ""
    created_at: datetime
    chat_messages: list[dict] = []
    generation_status: str | None = None


class AnalysisListItem(BaseModel):
    id: str
    project_id: str
    commit_sha: str
    commit_message: str = ""
    created_at: datetime
    generation_status: str | None = None


class FollowUpRequest(BaseModel):
    message: str


class FollowUpResponse(BaseModel):
    user_message: dict
    assistant_message: dict
