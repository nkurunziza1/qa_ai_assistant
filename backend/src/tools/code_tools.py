import re

from src.rag.embeddings import embed_texts
from src.rag.service import vector_search


async def search_similar_code(project_id: str, query: str, limit: int = 8) -> list[dict]:
    vectors = await embed_texts([query])
    return await vector_search(project_id=project_id, query_embedding=vectors[0], limit=limit)


def extract_api_routes(files: list[dict]) -> list[str]:
    routes: set[str] = set()
    fastapi_pattern = re.compile(r'@(app|router)\.(get|post|put|patch|delete)\(["\']([^"\']+)["\']')
    express_pattern = re.compile(r"(app|router)\.(get|post|put|patch|delete)\(['\"]([^'\"]+)['\"]")
    for file_item in files:
        content = file_item["content"]
        for match in fastapi_pattern.findall(content):
            routes.add(f"{match[1].upper()} {match[2]}")
        for match in express_pattern.findall(content):
            routes.add(f"{match[1].upper()} {match[2]}")
    return sorted(routes)
