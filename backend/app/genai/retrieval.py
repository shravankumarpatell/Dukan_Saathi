from typing import Optional, List, Dict
"""RAG retrieval service — local hashed embeddings and in-memory L2 search.

Chat and vision use Vertex Gemini (ADC). Embeddings stay local so retrieval
does not need a Gemini API key or a separate Vertex embedding endpoint.
"""

import hashlib
import numpy as np

from app.genai.config import settings
from app.genai.logger import logger

EMBED_DIM = 256


class _FlatL2:
    """Squared L2 search over a small in-memory matrix.

    The native FAISS library is blocked by Windows Application Control, and
    this index only stores hashed chat chunks, so brute force is enough.
    """

    def __init__(self, dimension: int):
        self.dimension = dimension
        self._vectors = np.zeros((0, dimension), dtype=np.float32)

    @property
    def ntotal(self) -> int:
        return int(self._vectors.shape[0])

    def add(self, vectors: np.ndarray) -> None:
        rows = np.ascontiguousarray(vectors, dtype=np.float32)
        if rows.ndim == 1:
            rows = rows.reshape(1, -1)
        if rows.size == 0:
            return
        if rows.shape[1] != self.dimension:
            raise ValueError(f"expected dim {self.dimension}, got {rows.shape[1]}")
        self._vectors = rows if self.ntotal == 0 else np.vstack([self._vectors, rows])

    def search(self, queries: np.ndarray, k: int):
        queries = np.ascontiguousarray(queries, dtype=np.float32)
        if queries.ndim == 1:
            queries = queries.reshape(1, -1)
        nq = queries.shape[0]
        k = max(int(k), 1)
        distances = np.full((nq, k), np.float32(np.inf), dtype=np.float32)
        indices = np.full((nq, k), -1, dtype=np.int64)
        n = self.ntotal
        if n == 0:
            return distances, indices
        take = min(k, n)
        q2 = np.sum(queries * queries, axis=1, keepdims=True)
        v2 = np.sum(self._vectors * self._vectors, axis=1)
        dist = q2 + v2 - 2.0 * (queries @ self._vectors.T)
        order = np.argpartition(dist, take - 1, axis=1)[:, :take]
        part = np.take_along_axis(dist, order, axis=1)
        sort_idx = np.argsort(part, axis=1)
        chosen = np.take_along_axis(order, sort_idx, axis=1)
        chosen_dist = np.take_along_axis(part, sort_idx, axis=1)
        indices[:, :take] = chosen
        distances[:, :take] = chosen_dist.astype(np.float32)
        return distances, indices


def _hash_embed(text: str, dim: int = EMBED_DIM) -> np.ndarray:
    vec = np.zeros(dim, dtype=np.float32)
    for tok in (text or "").lower().split():
        h = int(hashlib.md5(tok.encode("utf-8")).hexdigest(), 16)
        vec[h % dim] += 1.0
    n = np.linalg.norm(vec)
    if n:
        vec /= n
    return vec


class RetrievalService:
    def __init__(self):
        self.dimension = EMBED_DIM
        self.index = _FlatL2(self.dimension)
        self.documents = []

    async def _get_embeddings(self, texts: List[str]) -> np.ndarray:
        return np.vstack([_hash_embed(t) for t in texts]).astype(np.float32)

    async def index_documents(self, chunks: List[str]):
        if not chunks:
            return

        logger.info("Indexing %d documents", len(chunks))
        embeddings = await self._get_embeddings(chunks)
        self.index.add(embeddings)
        self.documents.extend(chunks)

    async def search(self, query: str) -> List[str]:
        if self.index.ntotal == 0:
            return []

        logger.info("Searching index: %s", query[:80])
        query_embedding = await self._get_embeddings([query])

        distances, indices = self.index.search(query_embedding, settings.retrieval.top_k)

        results = []
        for i, idx in enumerate(indices[0]):
            if idx != -1 and distances[0][i] < settings.retrieval.similarity_threshold:
                results.append(self.documents[idx])

        logger.info("Search complete: %d matches", len(results))
        return results
