# Deploying the live demo (free)

The whole app (FastAPI API + built React dashboard + FAISS index + trained router) is one Docker image. It uses about 220 MB of RAM at runtime, so it fits in free tiers.

## Option A: Render (free, recommended)
1. Sign in at https://render.com with GitHub. The free web service plan needs no paid plan.
2. **New → Blueprint**, pick the `NeuroRoute` repo. Render reads `render.yaml` (Docker runtime, free plan, health check `/api/health`).
3. When asked, paste `GROQ_API_KEY` (and optionally `OPENROUTER_API_KEY` for the vision node).
4. The first build takes about 8–12 min (Node build of the dashboard, Python deps, embedding model download). You then get `https://neuroroute-xxxx.onrender.com`.

Free-plan behaviour: the service sleeps after 15 min without traffic, and the first request after that takes about 1 min to wake it. Open the URL a minute before you present.

## Option B: Hugging Face Spaces (Docker)
In the Space creation form choose **SDK: Docker** and the hardware **CPU basic · 2 vCPU · 16 GB · FREE**. Upgraded hardware is paid, but CPU basic is not.
1. Add the secrets `GROQ_API_KEY` / `OPENROUTER_API_KEY` under Settings → Variables and secrets.
2. Push the repo to the Space with `deploy/HF_SPACE_README.md` as its `README.md` (the Space needs that YAML header, `app_port: 7860`).

## Run locally (no hosting)
```bash
docker build -t neuroroute . && docker run -p 7860:7860 --env-file .env neuroroute
```
