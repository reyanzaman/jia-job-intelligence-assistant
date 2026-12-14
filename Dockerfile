# Jia, ready to host for the judges' link (Render, Railway, Fly or any Docker host).
# Secrets are set in the host's dashboard, never baked in: LLM_API_KEY, LLM_API_KEY_BACKUP, JSEARCH_KEY, DEMO_PASSCODE.
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY unlockd unlockd
COPY demo demo
COPY data/unlockd.db data/unlockd.db
ENV TESSERACT_CMD=/usr/bin/tesseract PYTHONUNBUFFERED=1 PORT=8000
EXPOSE 8000
CMD ["sh", "-c", "uvicorn unlockd.server:app --host 0.0.0.0 --port $PORT"]
