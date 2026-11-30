# syntax=docker/dockerfile:1
# ---------------------------------------------------------------------------
# Saathi backend — CPU image (Kokoro + faster-whisper).
#
# Build from this directory:
#   docker build -t saathi-api apps/backend
#
# Model weights ARE baked in at build time so a judge can boot the image with
# no network and no API keys. The download is cached by Docker layer caching.
#   docker build -t saathi-api apps/backend
#   docker run --rm -p 8000:8000 saathi-api
# ---------------------------------------------------------------------------
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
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

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY scripts/download_models.py ./scripts/download_models.py

# Bake Whisper + Kokoro before copying app code, so code changes do not
# invalidate the 200-second model download layer.
RUN python scripts/download_models.py --whisper "$WHISPER_MODEL" \
    && useradd --create-home --uid 10001 saathi \
    && mkdir -p /data \
    && chown -R saathi:saathi /data /models

COPY app ./app
COPY run.py ./
USER saathi

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4)"

CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
