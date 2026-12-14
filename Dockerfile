# Jia in one container, for a free Hugging Face Space (or any Docker host).
# The web app serves the one public port (7860); the API runs behind it on 127.0.0.1:8000.
# Secrets go in the host's settings, never in the image: LLM_API_KEY (optional LLM_API_KEY_BACKUP), JSEARCH_KEY, DEMO_PASSCODE.

FROM node:22-slim AS web
WORKDIR /web
# Next.js bakes its /api rewrites at build time, so the API address must be set before the build.
ENV JIA_API=http://127.0.0.1:8000 NEXT_TELEMETRY_DISABLED=1
COPY web/package.json web/pnpm-lock.yaml ./
RUN npx -y pnpm@10 install --frozen-lockfile
COPY web/ ./
RUN npx -y pnpm@10 build

FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr && rm -rf /var/lib/apt/lists/*
COPY --from=web /usr/local/bin/node /usr/local/bin/node
# Spaces run as user 1000; caches (voices, courses, uploads) are written under /app/data.
RUN useradd -m -u 1000 user && mkdir -p /app/data && chown user /app /app/data
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY --chown=user unlockd unlockd
COPY --chown=user demo demo
COPY --chown=user data/unlockd.db data/unlockd.db
COPY --from=web --chown=user /web web
USER user
# Not secret: which models and voice to use, and the hosted-demo switches (auto-fill needs a visible browser, so it's off).
ENV LLM_PROVIDER=openai LLM_FALLBACK_MODEL=gpt-5.6-luna TTS_PROVIDER=openai \
    JIA_PUBLIC=1 JIA_ALLOW_AUTOFILL=0 JIA_API=http://127.0.0.1:8000 \
    TESSERACT_CMD=/usr/bin/tesseract PYTHONUNBUFFERED=1 NEXT_TELEMETRY_DISABLED=1 HOME=/home/user
EXPOSE 7860
CMD ["sh", "-c", "uvicorn unlockd.server:app --host 127.0.0.1 --port 8000 & cd web && exec node node_modules/next/dist/bin/next start -p 7860 -H 0.0.0.0"]
