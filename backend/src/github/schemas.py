from pydantic import BaseModel


class GitHubAuthUrlResponse(BaseModel):
    url: str


class GitHubRepo(BaseModel):
    id: int
    name: str
    full_name: str
    private: bool


class GitHubBranch(BaseModel):
    name: str


class OAuthCallbackResponse(BaseModel):
    success: bool
    user_id: str
