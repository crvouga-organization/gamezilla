#!/usr/bin/env bash
set -euo pipefail
umask 077
clients=${1:-48}
rate=${2:-12500}
updates=${3:-0}
if (( $# > 3 )) || [[ ! $clients =~ ^[1-9][0-9]?$ || ! $rate =~ ^[1-9][0-9]{0,4}$ || ! $updates =~ ^(0|20)$ ]] || (( clients > 76 )); then
  echo "Usage: $0 [1-76 writers] [1-99999 moves per second] [0 or 20 percent background updates]" >&2
  exit 2
fi
threads=$((clients > 48 ? 8 : clients < 4 ? clients : 4))
echo "Writers $clients, offered moves/s $rate, background updates $updates%"
if ! command -v initdb >/dev/null; then
  PATH="$(pg_config --bindir):$PATH"
fi
for variable in "${!PG@}"; do unset "$variable"; done
root=$(mktemp -d "$HOME/.rated-journal.XXXXXXXX")
cd "$root"
export PGDATA="$root/data" PGHOST="$root" PGDATABASE=postgres
cleanup() {
  if [[ -f "$PGDATA/postmaster.pid" ]]; then
    pg_ctl -D "$PGDATA" -m fast -w stop || return 1
  fi
  rm -rf -- "$root"
}
trap cleanup EXIT
df -T "$root"
[[ "$root" =~ ^/[a-zA-Z0-9_./-]+$ ]] || exit 1
if [[ $(stat -f -c %T "$root") == tmpfs ]]; then
  echo "Use a disk-backed home directory" >&2
  exit 1
fi
initdb --no-locale -E UTF8 --auth-host=reject --auth-local=trust >/dev/null
start_cluster() {
  pg_ctl -l "$root/postgres.log" -o "-h '' -k '$root' -c shared_buffers=128MB -c max_wal_size=1GB" -w start
}
start_cluster
psql -X -v ON_ERROR_STOP=1 <<'SQL'
SHOW fsync;
SHOW synchronous_commit;
CREATE TABLE turns (
  game bigint NOT NULL, seq integer NOT NULL, command uuid NOT NULL,
  body bytea NOT NULL, PRIMARY KEY(game,seq), UNIQUE(game,command)
);
INSERT INTO turns SELECT i,0,gen_random_uuid(),decode(repeat('ab',96),'hex')
  FROM generate_series(1,100000) AS i;
CREATE TABLE probe (id bigint PRIMARY KEY, body bytea NOT NULL);
INSERT INTO probe SELECT i,decode(repeat('ab',192),'hex') FROM generate_series(1,300000) AS i;
VACUUM ANALYZE probe;
VACUUM ANALYZE turns;
CHECKPOINT;
SQL
cat >move.sql <<'SQL'
\set game random(1,100000)
INSERT INTO turns (game,seq,command,body)
SELECT game,seq+1,gen_random_uuid(),decode(repeat('ae',96),'hex')
FROM turns WHERE game=:game ORDER BY seq DESC LIMIT 1
ON CONFLICT DO NOTHING RETURNING seq;
SQL
cat >read.sql <<'SQL'
\set key random(1,300000)
SELECT body FROM probe WHERE id=:key;
SQL
cat >update.sql <<'SQL'
\set key random(1,300000)
UPDATE probe SET body = decode(repeat('bc',192),'hex') WHERE id=:key;
SQL
cat >retry.sql <<'SQL'
\set game random(1,100000)
INSERT INTO turns (game,seq,command,body)
SELECT game,seq+1,command,body FROM turns WHERE game=:game AND seq=0
ON CONFLICT DO NOTHING RETURNING seq;
SQL
query() { psql -X -v ON_ERROR_STOP=1 -Atc "$1"; }
before=$(query "SELECT pg_current_wal_insert_lsn()")
background=(-c 10 -f read.sql)
if [[ "$updates" == 20 ]]; then
  background=(-c 16 -f read.sql@4 -f update.sql@1)
fi
pgbench -n -M prepared "${background[@]}" -j 2 -T 65 -R 13345 -l --log-prefix=background --sampling-rate=0.05 >background.log & load_pid=$!
pgbench -n -M prepared -c 3 -j 1 -T 65 -R 100 -f retry.sql >retries.log & retries=$!
pgbench -n -M prepared -c "$clients" -j "$threads" -T 60 -R "$rate" -P 15 -l --sampling-rate=0.05 -f move.sql >writes.log
wait "$load_pid"
wait "$retries"
cat writes.log background.log retries.log
query "SELECT pg_wal_lsn_diff(pg_current_wal_insert_lsn(),'$before') AS wal_bytes,pg_size_pretty(pg_total_relation_size('turns'))"
snapshot="SELECT count(*)-100000,sum(seq),sum(hashtextextended(t::text,0)) FROM turns t"
psql -X -v ON_ERROR_STOP=1 <<'SQL'
DO $$
DECLARE tip integer;
BEGIN
  SELECT max(seq) INTO tip FROM turns WHERE game=1;
  INSERT INTO turns VALUES(1,tip,gen_random_uuid(),decode('00','hex')) ON CONFLICT DO NOTHING;
  IF FOUND THEN RAISE EXCEPTION 'stale revision accepted'; END IF;
  INSERT INTO turns SELECT game,tip+1,command,decode('00','hex') FROM turns WHERE game=1 AND seq=0 ON CONFLICT DO NOTHING;
  IF FOUND THEN RAISE EXCEPTION 'repeated command accepted'; END IF;
END $$;
SQL
expected=$(query "$snapshot")
pg_ctl -m immediate -w stop
start_cluster
actual=$(query "$snapshot")
inserted=${actual%%|*}
attempts=$(awk '/transactions actually processed/ {print $NF}' writes.log)
echo "Attempts $attempts, inserts $inserted, conflicts $((attempts-inserted))"
[[ "$inserted" -gt 0 && "$inserted" -le "$attempts" ]]
echo "Inserted, sequence sum and row checksum before restart $expected after restart $actual"
[[ "$expected" == "$actual" ]]
[[ $(query "SELECT count(*) FROM turns WHERE seq>0 AND body<>decode(repeat('ae',96),'hex')") == 0 ]]
[[ $(query 'SELECT count(*) FROM (SELECT game FROM turns GROUP BY game HAVING max(seq)+1<>count(*)) gaps') == 0 ]]
python3 - "$inserted" "$rate" <<'PY'
import glob
import sys

inserted, rate = map(int, sys.argv[1:])
print('Accepted turns per second', round(inserted / 60, 1), 'offered', rate)
for name, pattern in [('Turns', 'pgbench_log.*'), ('Background', 'background.*[0-9]')]:
    samples = []
    for path in glob.glob(pattern):
        with open(path) as log:
            for line in log:
                fields = line.split()
                elapsed, lag = int(fields[2]), int(fields[6])
                samples.append((elapsed, lag, elapsed - lag))
    if not samples:
        raise SystemExit(f'{name}: no latency samples collected')
    for index, label in enumerate(('total', 'schedule lag', 'execution')):
        values = sorted(sample[index] for sample in samples)
        print(name, label, 'sampled ms', [(p, values[int(len(values)*p)]/1000) for p in (.5,.95,.99)])
PY
