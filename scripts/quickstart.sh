#!/usr/bin/env bash
set -euo pipefail

if [ ! -f .env ]; then
  cp .env.example .env
  ENC_KEY=$(openssl rand -hex 32)
  SESS_SEC=$(openssl rand -hex 32)
  sed -i "s|^ENCRYPTION_KEY=.*|ENCRYPTION_KEY=${ENC_KEY}|" .env
  sed -i "s|^SESSION_SECRET=.*|SESSION_SECRET=${SESS_SEC}|" .env
  echo "[askmink] Created .env with freshly generated ENCRYPTION_KEY and SESSION_SECRET."
fi

docker compose up --build -d
echo "[askmink] Running at http://127.0.0.1:3000"
