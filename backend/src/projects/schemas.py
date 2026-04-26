from datetime import datetime

from pydantic import BaseModel


class CreateProjectRequest(BaseModel):
    name: str
    repo_full_name: str
    branch: str


class ProjectResponse(BaseModel):
    id: str
    name: str
    repo_full_name: str
    branch: str
    indexed: bool
    last_analyzed_commit: str | None = None
    created_at: datetime
