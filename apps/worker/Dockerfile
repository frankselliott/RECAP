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
# Only for build machines behind a TLS-intercepting proxy: the proxy's PUBLIC CA certificate, base64.
# (Not a secret. Plain ARG because hosted builders such as Railway don't support secret mounts.)
ARG EXTRA_CA_CERT_B64=""
RUN if [ -n "$EXTRA_CA_CERT_B64" ]; then echo "$EXTRA_CA_CERT_B64" | base64 -d > /usr/local/share/ca-certificates/extra-ca.crt && update-ca-certificates >/dev/null; fi
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt PIP_CERT=/etc/ssl/certs/ca-certificates.crt
RUN npm ci -w @studio/worker -w @studio/engine -w @studio/core --omit=dev --ignore-scripts

# Optional on-worker transcription (no transcription provider key needed; slower, CPU only):
#   --build-arg WITH_LOCAL_ASR=true   then run with TRANSCRIPTION_PROVIDER=local-whisper
ARG WITH_LOCAL_ASR=false
COPY workers/asr/requirements.txt workers/asr/requirements.txt
RUN if [ "$WITH_LOCAL_ASR" = "true" ]; then \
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
ENV NODE_ENV=production WORKER_DIR=/work TRANSCRIPTION_PROVIDER=openai-whisper-1 RENDER_LOG=1
# Secrets (SUPABASE_SECRET_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY, CANVA_*) come from the host's secret store at run time.
CMD ["npx", "tsx", "apps/worker/src/index.ts"]
