# syntax=docker/dockerfile:1
# ---------------------------------------------------------------------------
# Saathi backend — CPU image (Kokoro + faster-whisper).
#
# Build from this directory:
#   docker build -t saathi-api apps/backend
#
# Model weights ARE baked in at build time so a judge can boot the image with
# no network and no API keys. The download is cached by Docker layer caching;
# pip uses a BuildKit cache mount so retries do not reinstall the wheel stack.
#   docker build -t saathi-api apps/backend
#   docker run --rm -p 8000:8000 saathi-api
# ---------------------------------------------------------------------------
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HF_HOME=/models/huggingface \
    HF_HUB_CACHE=/models/huggingface/hub \
    KOKORO_MODEL_DIR=/models/kokoro \
    DATABASE_URL=sqlite+aiosqlite:////data/saathi.db \
    STT_MODEL=Systran/faster-whisper-small

ARG WHISPER_MODEL=Systran/faster-whisper-small

# libgomp is required by the onnxruntime / CTranslate2 wheels.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# The cache mount lives outside the image, so it speeds up rebuilds without
# adding hundreds of MB to the final layers.
COPY requirements.txt ./
RUN --mount=type=cache,target=/root/.cache/pip,sharing=locked \
    pip install -r requirements.txt

COPY scripts/download_models.py ./scripts/download_models.py

# Bake Whisper + Kokoro before copying app code, so code changes do not
# invalidate the 200-second model download layer. Three attempts absorb a flaky
# CDN; the script itself clears stale Hugging Face locks before it starts.
RUN set -eu; \
    ok=0; \
    for attempt in 1 2 3; do \
        if python scripts/download_models.py --whisper "$WHISPER_MODEL"; then ok=1; break; fi; \
        echo "model download attempt $attempt failed; retrying in $((attempt * 5))s…" >&2; \
        sleep $((attempt * 5)); \
    done; \
    if [ "$ok" -ne 1 ]; then echo "FATAL: model weights could not be downloaded" >&2; exit 1; fi

RUN useradd --create-home --uid 10001 saathi \
    && mkdir -p /data \
    && chown -R saathi:saathi /data /models

COPY app ./app
COPY run.py ./
USER saathi

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4)"

CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
