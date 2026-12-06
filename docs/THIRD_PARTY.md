# Third-party disclosure

NeuroRoute is original code. It relies on the third-party technologies listed below. Which models are active at runtime depends on the keys configured (see `GET /api/catalog`).

## AI models and inference services
| Name | Provider / licence | Used for |
|---|---|---|
| ALLaM 2 7B (`allam-2-7b`) | SDAIA (open weights) via Groq API, free tier | `small` tier |
| gpt-oss-20b (`openai/gpt-oss-20b`) | OpenAI open-weight (Apache-2.0) via Groq API | `medium` tier, program-aided math |
| gpt-oss-120b (`openai/gpt-oss-120b`) | OpenAI open-weight (Apache-2.0) via Groq API | `large` tier |
| Qwen 3.8 27B (`qwen/qwen3.8-27b`) | Alibaba (Apache-2.0) via Groq API | `verifier` (different family from the answerers) |
| Whisper large-v3-turbo | OpenAI (MIT) via Groq API | speech-to-text |
| Gemma 4 31B IT (`google/gemma-4-31b-it:free`) | Google (Gemma licence) via OpenRouter, free tier | `vision` |
| Nemotron 3.5 Super VL (free) | NVIDIA via OpenRouter | vision fallback |
| Gemini 2.5 Flash / Claude Sonnet | Google / Anthropic APIs | optional tiers (not used in the reported results) |
| Llama 3.2 1B / 3B, Qwen2.5 1.5B | Meta / Alibaba, run locally via Ollama (CPU) | local fallback for every tier |
| BAAI/bge-small-en-v1.5 | BAAI (MIT), run via fastembed (ONNX) | sentence embeddings (retrieval + estimator) |

## Datasets
| Dataset | Licence | Used for |
|---|---|---|
| GSM8K (`openai/gsm8k`) | MIT | math word problems (benchmark + router training) |
| MMLU (`cais/mmlu`) | MIT | general and high-stakes (medicine, law, accounting) multiple choice |
| HotpotQA distractor (`hotpot_qa`) | CC BY-SA 4.0 | multi-hop questions and the Wikipedia-paragraph retrieval corpus |
| Hand-written "simple" set | original | easy queries (greetings, trivial facts, arithmetic) |

## Libraries and frameworks
| Library | Licence | Used for |
|---|---|---|
| FastAPI, Uvicorn, Starlette | MIT / BSD | API + SSE streaming |
| Pydantic | MIT | data contracts |
| httpx | BSD | async provider calls |
| FAISS (faiss-cpu) | MIT | vector index |
| fastembed | Apache-2.0 | ONNX embedding runtime |
| scikit-learn, NumPy, joblib | BSD | estimator heads, calibrator, LinUCB maths |
| Hugging Face `datasets` | Apache-2.0 | dataset loading |
| matplotlib, pandas | PSF / BSD | benchmark charts |
| React, Vite, TypeScript, Tailwind CSS | MIT | dashboard |
| pptxgenjs | MIT | presentation generation |
| Playwright, imageio-ffmpeg | Apache-2.0 / BSD | dashboard screenshots and demo-video recording |
| React Flow (@xyflow/react) | MIT | live pathway graph |
| Recharts, lucide-react | MIT / ISC | charts and icons |
| Ollama | MIT | local model serving |

## Services
| Service | Used for |
|---|---|
| Groq Cloud (free tier) | hosted open-weight model inference (LPU) |
| OpenRouter (free tier) | vision model inference |
| Hugging Face Spaces (free tier) | live demo hosting |
| GitHub | source repository |

## Development tools
The project was built with help from Claude Code (Anthropic). Claude Opus 5.5 planned the work and Claude Sonnet 5.5 subagents implemented sub-modules. All code was reviewed and integrated in this repository.
