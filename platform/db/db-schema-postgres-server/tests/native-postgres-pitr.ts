import { expect } from 'bun:test';
import { cpSync, existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { PostgresSqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import {
  type Commands,
  RESTORE_POINT,
  withCluster,
} from './native-postgres-cluster';

const REFUSES_TO_START_OR_CONNECT = /pg_ctl|psql/;

function query(cmd: Commands, statement: string) {
  return cmd(
    'psql',
    '-X',
    '-w',
    '-At',
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    statement
  ).trim();
}

function walSegment(cmd: Commands, lsn: string) {
  expect(lsn).toMatch(/^[0-9A-F]+\/[0-9A-F]+$/);
  const segment = query(cmd, `SELECT pg_walfile_name('${lsn}'::pg_lsn)`);
  expect(segment).toMatch(/^[0-9A-F]{24}$/);
  return segment;
}

export async function captureRecoveryPoint(
  cmd: Commands,
  client: PostgresSqlClient
) {
  cmd(
    'pg_basebackup',
    '-w',
    '--checkpoint=fast',
    '--wal-method=stream',
    '--manifest-checksums=SHA256',
    '-D',
    'base'
  );
  cmd('pg_verifybackup', '--exit-on-error', 'base');
  query(cmd, 'SELECT pg_switch_wal()');
  const row = {
    id: 'saved',
    receipt: 'before-loss',
    verdict: '勝利',
    score: 2 ** 34,
    summary: 'after base backup',
  };
  await client.run(
    sql`INSERT INTO rounds(id,receipt,verdict,score,summary) VALUES (${row.id},${row.receipt},${row.verdict},${row.score},${row.summary})`
  );
  expect(query(cmd, "SELECT receipt FROM rounds WHERE id='saved'")).toBe(
    row.receipt
  );
  const lsn = query(cmd, `SELECT pg_create_restore_point('${RESTORE_POINT}')`);
  const segment = walSegment(cmd, lsn);
  await client.transaction(async (tx) => {
    await tx.run(sql`DELETE FROM rounds`);
    await tx.run(
      sql`INSERT INTO rounds(id,receipt) VALUES ('lost','after-loss')`
    );
  });
  expect(query(cmd, 'SELECT receipt FROM rounds')).toBe('after-loss');
  const later = query(cmd, 'SELECT pg_current_wal_flush_lsn()');
  const end = walSegment(cmd, later);
  expect(query(cmd, `SELECT '${later}'::pg_lsn > '${lsn}'::pg_lsn`)).toBe('t');
  query(cmd, 'SELECT pg_switch_wal()');
  return { row, lsn, segment, end, later };
}

type Evidence = Awaited<ReturnType<typeof captureRecoveryPoint>>;

async function verifyMissingWal(root: string, segment: string) {
  const archive = join(root, 'archive');
  const incomplete = join(root, 'incomplete-archive');
  cpSync(archive, incomplete, {
    recursive: true,
    filter: (path) => path !== join(archive, segment),
  });
  expect(existsSync(join(root, 'base', 'pg_wal', segment))).toBe(false);
  expect(existsSync(join(incomplete, segment))).toBe(false);
  let opened = false;
  await expect(
    withCluster(root, 'missing-wal', async () => {
      opened = true;
    })
  ).rejects.toThrow(REFUSES_TO_START_OR_CONNECT);
  expect(opened).toBe(false);
  const log = readFileSync(join(root, 'missing-wal.log'), 'utf8');
  expect(log).toContain(
    'recovery ended before configured recovery target was reached'
  );
  expect(log).toContain(segment);
}

export async function verifyArchiveRecovery(
  root: string,
  point: Evidence,
  check: () => Promise<void>
) {
  for (const segment of [point.segment, point.end]) {
    expect(statSync(join(root, 'archive', segment)).size).toBe(1024 * 1024);
  }
  await verifyMissingWal(root, point.segment);
  await withCluster(root, 'end-of-log', async (cmd) => {
    expect(
      query(cmd, `SELECT pg_last_wal_replay_lsn() >= '${point.later}'::pg_lsn`)
    ).toBe('t');
    expect(query(cmd, 'SELECT receipt FROM rounds')).toBe('after-loss');
  });
  await withCluster(root, 'replay', async (cmd) => {
    expect(query(cmd, 'SELECT pg_is_in_recovery()')).toBe('f');
    expect(query(cmd, 'SELECT pg_last_wal_replay_lsn()')).toBe(point.lsn);
    expect(readFileSync(join(root, 'replay.log'), 'utf8')).toContain(
      `recovery stopping at restore point "${RESTORE_POINT}"`
    );
    await check();
  });
  process.stdout.write(
    `PostgreSQL recovered to ${RESTORE_POINT} at ${point.lsn}. Verified physical backup checksums, rejection of missing manifests and WAL, the post-backup commit and exclusion of a deletion reproduced by full replay.\n`
  );
}
