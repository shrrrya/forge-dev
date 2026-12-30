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
# The PAT listener has its own TLS key, separate from Identity signing.
if [ ! -s "$keys/pat-key.pem" ]; then
  openssl genrsa -out "$keys/pat-key.pem" 2048
fi
if [ "$keys/pat-key.pem" -nt "$keys/pat-cert.pem" ] || ! openssl x509 -in "$keys/pat-cert.pem" -noout -checkend 86400 >/dev/null 2>&1; then
  openssl req -new -x509 -key "$keys/pat-key.pem" -days 365 -subj /CN=identity-pat \
    -addext "subjectAltName=DNS:identity-pat,DNS:localhost,IP:127.0.0.1" -out "$keys/pat-cert.pem"
fi
if [ "${1:-}" = configure-channeli ]; then
  python3 scripts/configure_channeli.py
fi
if [ -s "$keys/channeli.id" ] && [ -s "$keys/channeli.secret" ]; then
  CHANNELI_CLIENT_ID=$(cat "$keys/channeli.id")
  export CHANNELI_CLIENT_ID
fi
compose() {
  docker compose --project-name forge-demo --env-file .env.demo -f compose.demo.yaml "$@"
}
if [ "${1:-}" = configure-channeli ]; then
  compose up -d --wait identity-db
  compose exec -T identity-db psql -X -v ON_ERROR_STOP=1 -U forge_identity < ../forge-identity/db/credentials.sql
  compose up -d --build --wait --no-deps identity gateway web
  exit
fi
if [ "${1:-}" = configure-smtp ]; then
  compose up -d --build --wait identity
  exec python3 scripts/configure_smtp.py
fi
if [ "${1:-}" = check-smtp ]; then
  compose exec -T identity python -c 'from registration import check_smtp; check_smtp()'
  exit
fi
if [ "${1:-}" = check-mcp ]; then
  test -s .env.demo.developer && test -s .env.demo.mentor || { echo "Run ./demo.sh seed first" >&2; exit 1; }
  shift
  cat .env.demo.developer .env.demo.mentor | compose exec -T mcp node check_demo.mjs "$@"
  exit
fi
if [ "${1:-}" = check-task-events ]; then
  exec python3 -B scripts/check_task_events.py
fi
if [ "${1:-}" = check-members ]; then
  exec python3 -B scripts/check_members.py
fi
if [ "${1:-}" = check-chat ]; then
  shift
  exec node scripts/check_chat.mjs "$@"
fi
if [ "${1:-}" = check-web ]; then
  test -s .env.demo.developer || { echo "Run ./demo.sh seed first" >&2; exit 1; }
  compose exec -T gateway node /run/forge/check_web.mjs < .env.demo.developer
  exit
fi
if [ "${1:-}" = check-tracker ]; then
  test -s .env.demo.developer || { echo "Run ./demo.sh seed first" >&2; exit 1; }
  compose exec -T identity python -c '
import grpc, sys
from forge.identity.v1 import member_pb2, member_pb2_grpc
with grpc.insecure_channel("127.0.0.1:50051") as channel:
    stub = member_pb2_grpc.IdentityServiceStub(channel)
    request = member_pb2.LoginRequest(email="developer@example.com", password=sys.stdin.read().strip())
    print(stub.Login(request, timeout=5).access_token)
' < .env.demo.developer | compose exec -T tracker tracker check-demo
  exit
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
