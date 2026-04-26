from openai import AsyncOpenAI

from src.config.settings import get_settings


def _client() -> AsyncOpenAI:
    settings = get_settings()
    return AsyncOpenAI(api_key=settings.openai_api_key, base_url=settings.openai_base_url)


async def embed_texts(texts: list[str]) -> list[list[float]]:
    settings = get_settings()
    client = _client()
    response = await client.embeddings.create(model=settings.openai_embedding_model, input=texts)
    return [item.embedding for item in response.data]
