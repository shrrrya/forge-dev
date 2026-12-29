#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
if [ ! -e .env.demo ]; then
  tmp=$(mktemp .env.demo.XXXXXX)
  trap 'rm -f "$tmp"' EXIT
  for service in IDENTITY TRACKER CHAT RABBITMQ; do
    value=$(openssl rand -hex 24)
    printf 'DEMO_%s_PASSWORD=%s\n' "$service" "$value" >> "$tmp"
  done
  ln "$tmp" .env.demo
  rm "$tmp"
  trap - EXIT
fi
if [ "${1:-}" = seed ]; then
  exec "${FORGE_SEED_PYTHON:-../forge-contracts/.venv/bin/python}" scripts/seed_demo.py
fi
if [ "$#" = 0 ]; then set -- up -d --wait; fi
exec docker compose --project-name forge-demo --env-file .env.demo -f compose.demo.yaml "$@"
