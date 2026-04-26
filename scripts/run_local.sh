#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND="$ROOT/backend"

cd "$BACKEND"

if [[ ! -f .env ]]; then
  echo "Missing $BACKEND/.env — copy from .env.example and fill values." >&2
  exit 1
fi

if [[ ! -d .venv ]]; then
  python3 -m venv .venv
fi

# shellcheck source=/dev/null
source .venv/bin/activate

pip install -q --upgrade pip
pip install -q -r requirements.txt

exec uvicorn src.main:app --reload --host 127.0.0.1 --port 8000
