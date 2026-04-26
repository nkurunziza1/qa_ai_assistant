import base64
from urllib.parse import quote

from src.github.service import github_get


def _path_url_segment(value: str) -> str:
    """Encode a path or ref segment for GitHub REST URLs (e.g. branch feature/foo)."""
    return quote(value, safe="")


TEXT_FILE_EXTENSIONS = (
    ".py",
    ".js",
    ".jsx",
    ".ts",
    ".tsx",
    ".md",
    ".json",
    ".yaml",
    ".yml",
    ".toml",
    ".sh",
    ".go",
    ".java",
    ".rb",
    ".php",
    ".css",
    ".html",
)


def _is_text_file(path: str) -> bool:
    return path.lower().endswith(TEXT_FILE_EXTENSIONS)


def _commit_message_first_line(raw: str) -> str:
    first_line = raw.split("\n", 1)[0].strip() or "(no message)"
    if len(first_line) > 240:
        first_line = first_line[:237] + "..."
    return first_line


async def get_latest_commit_info(repo_full_name: str, branch: str, token: str) -> tuple[str, str]:
    enc = _path_url_segment(branch)
    data = await github_get(f"/repos/{repo_full_name}/commits/{enc}", token)
    sha = data["sha"]
    raw = (data.get("commit") or {}).get("message") or ""
    return sha, _commit_message_first_line(raw)


async def get_commit_message_for_sha(repo_full_name: str, commit_sha: str, token: str) -> str:
    enc = _path_url_segment(commit_sha)
    data = await github_get(f"/repos/{repo_full_name}/commits/{enc}", token)
    raw = (data.get("commit") or {}).get("message") or ""
    return _commit_message_first_line(raw)


async def get_latest_commit_sha(repo_full_name: str, branch: str, token: str) -> str:
    sha, _ = await get_latest_commit_info(repo_full_name, branch, token)
    return sha


async def get_changed_files(repo_full_name: str, base_sha: str, head_sha: str, token: str) -> list[str]:
    data = await github_get(f"/repos/{repo_full_name}/compare/{base_sha}...{head_sha}", token)
    return [item["filename"] for item in data.get("files", []) if _is_text_file(item["filename"])]


async def get_file_content(repo_full_name: str, path: str, ref: str, token: str) -> str:
    enc_path = _path_url_segment(path)
    data = await github_get(f"/repos/{repo_full_name}/contents/{enc_path}", token, params={"ref": ref})
    content = data.get("content")
    if not content:
        return ""
    if data.get("encoding") == "base64":
        return base64.b64decode(content).decode("utf-8", errors="ignore")
    return content


async def fetch_files(repo_full_name: str, ref: str, token: str, paths: list[str]) -> list[dict]:
    files: list[dict] = []
    for path in paths:
        content = await get_file_content(repo_full_name, path, ref, token)
        if content:
            files.append({"path": path, "content": content})
    return files


async def fetch_full_repository(repo_full_name: str, branch: str, token: str) -> list[dict]:
    enc_branch = _path_url_segment(branch)
    ref_data = await github_get(f"/repos/{repo_full_name}/git/refs/heads/{enc_branch}", token)
    commit_sha = ref_data["object"]["sha"]
    tree_data = await github_get(f"/repos/{repo_full_name}/git/trees/{commit_sha}", token, params={"recursive": 1})
    paths = [item["path"] for item in tree_data.get("tree", []) if item.get("type") == "blob" and _is_text_file(item["path"])]
    # Pin to this commit so file contents match the tree even if the branch moves mid-fetch.
    return await fetch_files(repo_full_name, commit_sha, token, paths)
