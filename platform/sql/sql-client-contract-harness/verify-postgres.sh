#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if ! command -v initdb >/dev/null; then
  export PATH="$(pg_config --bindir):$PATH"
fi
umask 077
cluster=$(mktemp -d)
cleanup() {
  if [ -f "$cluster/data/postmaster.pid" ]; then
    pg_ctl -D "$cluster/data" -m immediate -w stop
  fi
  rm -rf -- "$cluster"
}
trap cleanup EXIT
SQL_CONTRACT_PASSWORD=$(openssl rand -hex 24)
SQL_CONTRACT_PORT=$(bun -e 'const s = Bun.listen({hostname:"127.0.0.1",port:0,socket:{data(){}}}); console.log(s.port); s.stop()')
export SQL_CONTRACT_PASSWORD SQL_CONTRACT_PORT
printf '%s\n' "$SQL_CONTRACT_PASSWORD" > "$cluster/password"
initdb -D "$cluster/data" --no-locale -E UTF8 -U postgres --auth=scram-sha-256 --pwfile="$cluster/password"
pg_ctl -D "$cluster/data" -o "-h 127.0.0.1 -p $SQL_CONTRACT_PORT -k ''" -w start
bun test --preload ./tests/live-postgres.ts tests

bun run ../../db/db-schema-postgres-server/tests/native-postgres-drill.ts
