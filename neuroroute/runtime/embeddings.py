"""Shared text embedding (fastembed, ONNX, CPU). L2-normalised float32 vectors."""
from __future__ import annotations

import threading

import numpy as np

from ..config import EMBED_MODEL

_model = None
_lock = threading.Lock()


def _get_model():
    global _model
    if _model is None:
        with _lock:
            if _model is None:
                from fastembed import TextEmbedding
                _model = TextEmbedding(EMBED_MODEL)
    return _model


def embed(texts: list[str]) -> np.ndarray:
    """Return float32 [n, dim] L2-normalised embeddings."""
    if not texts:
        return np.zeros((0, 384), dtype=np.float32)
    vecs = np.asarray(list(_get_model().embed(list(texts), batch_size=64)), dtype=np.float32)
    norms = np.linalg.norm(vecs, axis=1, keepdims=True)
    return vecs / np.maximum(norms, 1e-12)


def embed_one(text: str) -> np.ndarray:
    return embed([text])[0]
