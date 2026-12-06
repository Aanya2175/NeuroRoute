# --- build the dashboard
FROM node:22-slim AS web
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# --- runtime (Hugging Face Spaces / Render compatible)
FROM python:3.11-slim
ENV PYTHONUNBUFFERED=1 PORT=7860 HF_HOME=/app/.cache FASTEMBED_CACHE_PATH=/app/.cache/fastembed
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
COPY --from=web /web/dist ./web/dist
# pre-download the embedding model so the first request is fast
RUN python -c "from neuroroute.runtime.embeddings import embed; embed(['warmup'])" || true
RUN useradd -m app && chown -R app /app
USER app
EXPOSE 7860
CMD ["sh", "-c", "uvicorn api.server:app --host 0.0.0.0 --port ${PORT}"]
