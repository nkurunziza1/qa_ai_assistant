import ast
import hashlib
from dataclasses import dataclass


@dataclass
class CodeChunk:
    path: str
    chunk_id: str
    content: str
    content_hash: str


def _hash_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def chunk_python_file(path: str, content: str) -> list[CodeChunk]:
    chunks: list[CodeChunk] = []
    try:
        tree = ast.parse(content)
    except SyntaxError:
        tree = None

    if tree is None:
        return _fallback_chunk(path, content)

    lines = content.splitlines()
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            start = max(1, getattr(node, "lineno", 1))
            end = max(start, getattr(node, "end_lineno", start))
            snippet = "\n".join(lines[start - 1 : end]).strip()
            if snippet:
                chunk_id = f"{path}:{node.__class__.__name__}:{getattr(node, 'name', 'unknown')}:{start}-{end}"
                chunks.append(CodeChunk(path=path, chunk_id=chunk_id, content=snippet, content_hash=_hash_text(snippet)))
    return chunks if chunks else _fallback_chunk(path, content)


def chunk_generic_file(path: str, content: str) -> list[CodeChunk]:
    return _fallback_chunk(path, content)


def _fallback_chunk(path: str, content: str, max_size: int = 1800) -> list[CodeChunk]:
    lines = content.splitlines()
    chunks: list[CodeChunk] = []
    current: list[str] = []
    start_line = 1
    current_len = 0
    for idx, line in enumerate(lines, start=1):
        current.append(line)
        current_len += len(line) + 1
        if current_len >= max_size:
            text = "\n".join(current).strip()
            if text:
                chunk_id = f"{path}:block:{start_line}-{idx}"
                chunks.append(CodeChunk(path=path, chunk_id=chunk_id, content=text, content_hash=_hash_text(text)))
            current = []
            current_len = 0
            start_line = idx + 1
    if current:
        text = "\n".join(current).strip()
        if text:
            chunk_id = f"{path}:block:{start_line}-{len(lines)}"
            chunks.append(CodeChunk(path=path, chunk_id=chunk_id, content=text, content_hash=_hash_text(text)))
    return chunks
