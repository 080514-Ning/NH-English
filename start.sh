#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

if [ ! -f ".env" ]; then
  cp .env.example .env
  echo "[Init] Created .env from .env.example. Configure your API key in Web UI Settings."
fi

echo "=================================================="
echo "  NH English"
echo "  Local URL: http://127.0.0.1:8765"
echo "=================================================="

python3 -m uvicorn backend.main:app --host 0.0.0.0 --port 8765
