# Deployment

**Live:** https://neuroroute-09cb.onrender.com (Render free web service, Docker runtime)

The whole system is one Docker image. A Node stage builds the React dashboard; a `python:3.11-slim` stage serves the FastAPI API and the built dashboard on `$PORT`. The trained router, estimator, calibrator, cost model and FAISS index are in `data/`, so the service starts already trained. Runtime memory is about 220 MB.

## Render (current deployment)
1. render.com → **New → Blueprint** → select this repository. `render.yaml` defines a free Docker web service with health check `/api/health`.
2. Set the secrets `GROQ_API_KEY` and, for the vision node, `OPENROUTER_API_KEY`.
3. Every push to `main` redeploys automatically.

Free-plan note: the service sleeps after 15 idle minutes, and the first request after that takes about 1 minute.

## Hugging Face Spaces (alternative)
Create a Space with **SDK: Docker** and hardware **CPU basic (free)**, add the same secrets, and push this repo. Put this YAML header at the top of the Space's `README.md`:
```yaml
---
title: NeuroRoute
sdk: docker
app_port: 7860
---
```

## Local Docker
```bash
docker build -t neuroroute .
docker run -p 7860:7860 --env-file .env neuroroute
```
