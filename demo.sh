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
export DEMO_UID="$(id -u)" DEMO_GID="$(id -g)"
keys=.env.demo.keys
mkdir -p "$keys"
if [ ! -s "$keys/private.pem" ]; then
  openssl genrsa -out "$keys/private.pem" 2048
fi
openssl rsa -in "$keys/private.pem" -pubout -out "$keys/public.tmp" 2>/dev/null
if ! cmp -s "$keys/public.tmp" "$keys/public.pem"; then
  mv "$keys/public.tmp" "$keys/public.pem"
else
  rm "$keys/public.tmp"
fi
if [ ! -s "$keys/otp.key" ]; then
  openssl rand -out "$keys/otp.key" 32
fi
if [ "${1:-}" = check-identity ]; then
  for role in admin mentor developer; do
    test -s ".env.demo.$role" || { echo "Run ./demo.sh seed first" >&2; exit 1; }
  done
  cat .env.demo.admin .env.demo.mentor .env.demo.developer |
    docker compose --project-name forge-demo --env-file .env.demo -f compose.demo.yaml exec -T identity python check_demo.py
  exit
fi
if [ "${1:-}" = seed ]; then
  exec "${FORGE_SEED_PYTHON:-../forge-contracts/.venv/bin/python}" scripts/seed_demo.py
fi
if [ "$#" = 0 ]; then set -- up -d --wait; fi
exec docker compose --project-name forge-demo --env-file .env.demo -f compose.demo.yaml "$@"
