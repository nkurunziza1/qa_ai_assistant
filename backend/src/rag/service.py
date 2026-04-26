from collections import defaultdict

from src.config.settings import get_settings
from src.db.mongo import get_db
from src.rag.chunking import CodeChunk, chunk_generic_file, chunk_python_file
from src.rag.embeddings import embed_texts


def _chunk_for_path(path: str, content: str) -> list[CodeChunk]:
    if path.endswith(".py"):
        return chunk_python_file(path, content)
    return chunk_generic_file(path, content)


async def upsert_chunks(project_id: str, files: list[dict]) -> int:
    db = get_db()
    code_chunks = db["code_chunks"]
    total_upserts = 0
    by_path: dict[str, list[CodeChunk]] = defaultdict(list)

    for file_item in files:
        path = file_item["path"]
        content = file_item["content"]
        for chunk in _chunk_for_path(path, content):
            by_path[path].append(chunk)

    for path, chunks in by_path.items():
        existing = {
            item["chunk_id"]: item
            async for item in code_chunks.find({"project_id": project_id, "path": path}, {"chunk_id": 1, "content_hash": 1})
        }
        new_chunks = [chunk for chunk in chunks if existing.get(chunk.chunk_id, {}).get("content_hash") != chunk.content_hash]
        if not new_chunks:
            continue
        embeddings = await embed_texts([chunk.content for chunk in new_chunks])
        for chunk, embedding in zip(new_chunks, embeddings):
            await code_chunks.update_one(
                {"project_id": project_id, "chunk_id": chunk.chunk_id},
                {
                    "$set": {
                        "project_id": project_id,
                        "path": chunk.path,
                        "chunk_id": chunk.chunk_id,
                        "content": chunk.content,
                        "content_hash": chunk.content_hash,
                        "embedding": embedding,
                    }
                },
                upsert=True,
            )
            total_upserts += 1
    return total_upserts


async def vector_search(project_id: str, query_embedding: list[float], limit: int = 10) -> list[dict]:
    settings = get_settings()
    db = get_db()
    pipeline = [
        {
            "$vectorSearch": {
                "index": settings.mongodb_vector_index,
                "path": "embedding",
                "queryVector": query_embedding,
                "numCandidates": max(limit * 20, 50),
                "limit": limit,
                "filter": {"project_id": project_id},
            }
        },
        {"$project": {"_id": 0, "path": 1, "chunk_id": 1, "content": 1}},
    ]
    cursor = db["code_chunks"].aggregate(pipeline)
    return [doc async for doc in cursor]
