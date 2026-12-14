# syntax=docker/dockerfile:1
# Story Studio worker: FFmpeg rendering, checks, transcription calls, packaging and Canva jobs.
# Build from the repository root:  docker build -f apps/worker/Dockerfile -t story-studio-worker .
ARG BASE_IMAGE=node:22-trixie-slim
FROM ${BASE_IMAGE}

# FFmpeg with libass for captions; fonts the brand profiles name (Inter, DejaVu, Caladea, Carlito, Noto incl. Bengali); zip for packages.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg fonts-inter fonts-dejavu-core fonts-noto-core fonts-crosextra-caladea fonts-crosextra-carlito zip ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/engine/package.json packages/engine/
COPY packages/studio/package.json packages/studio/
COPY apps/worker/package.json apps/worker/
# Optional build secret for networks that intercept TLS:  --secret id=extra_ca,src=/path/to/ca.crt
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -f /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
    npm ci -w @studio/worker -w @studio/engine -w @studio/core --omit=dev --ignore-scripts

# Optional on-worker transcription (no transcription provider key needed; slower, CPU only):
#   --build-arg WITH_LOCAL_ASR=true   then run with TRANSCRIPTION_PROVIDER=local-whisper
ARG WITH_LOCAL_ASR=false
COPY workers/asr/requirements.txt workers/asr/requirements.txt
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ "$WITH_LOCAL_ASR" = "true" ]; then \
      if [ -f /run/secrets/extra_ca ]; then export PIP_CERT=/run/secrets/extra_ca; fi; \
      apt-get update && apt-get install -y --no-install-recommends python3 python3-venv && rm -rf /var/lib/apt/lists/* \
      && python3 -m venv /opt/asr && /opt/asr/bin/pip install --no-cache-dir -r workers/asr/requirements.txt; \
    fi
ENV WHISPER_PYTHON=/opt/asr/bin/python HF_HOME=/work/.hf

COPY workers/asr workers/asr
COPY packages/engine packages/engine
COPY packages/studio packages/studio
COPY apps/worker apps/worker

# Work files (normalised media, renders) are a cache; originals stay in private storage.
RUN useradd --create-home --uid 10001 worker && mkdir -p /work && chown worker /work
USER worker
ENV NODE_ENV=production WORKER_DIR=/work TRANSCRIPTION_PROVIDER=openai-whisper-1
# Secrets (SUPABASE_SECRET_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY, CANVA_*) come from the host's secret store at run time.
CMD ["npx", "tsx", "apps/worker/src/index.ts"]
