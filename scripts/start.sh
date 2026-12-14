#!/usr/bin/env sh
# Install (first run only) and start Jia on this computer (macOS or Linux).
#   sh scripts/start.sh        (Ctrl+C to stop)
set -e
cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created .env. Open it, fill in LLM_API_KEY and JSEARCH_KEY, then run this script again."
  exit 1
fi
if [ ! -d .venv ]; then
  echo "Installing the Python parts (first run only)..."
  python3 -m venv .venv
  .venv/bin/python -m pip install -q -r requirements.txt
fi
if [ ! -f web/.next/BUILD_ID ]; then
  echo "Installing and building the web app (first run only, a few minutes)..."
  npx -y pnpm@10 --dir web install --frozen-lockfile
  npx -y pnpm@10 --dir web build
fi

.venv/bin/python -m uvicorn unlockd.server:app --port 8000 &
API=$!
trap 'kill $API 2>/dev/null' EXIT INT TERM
echo
echo "  Jia is starting at http://localhost:3000  (Ctrl+C to stop)"
echo
npx -y pnpm@10 --dir web start
