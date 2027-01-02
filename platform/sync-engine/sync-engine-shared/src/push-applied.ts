import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { join, type Sql } from '@platform/sql-shared/sql';
import {
  retrySqlBounded,
  runSqlChunks,
} from '@platform/sql-shared/sql-batches';

import { managedUpdatedAtIso } from './managed-columns';
import { topicRowId } from './owner-changes';

const LEGACY_WALL_CLOCK_MIN = 10n ** 15n;

export type PushAppliedClock = {
  readonly now: () => number;
};

export function compareCheckpoint(a: string, b: string): number {
  try {
    const da = BigInt(a);
    const db = BigInt(b);
    if (da === db) return 0;
    return da < db ? -1 : 1;
  } catch {
    return a < b ? -1 : a > b ? 1 : 0;
  }
}

export function isLegacyWallClockCheckpoint(checkpoint: string): boolean {
  try {
    return BigInt(checkpoint) >= LEGACY_WALL_CLOCK_MIN;
  } catch {
    return false;
  }
}

export function isContiguousNext(
  lastPushSeq: string | null,
  pushSeq: string
): boolean {
  try {
    const baseline =
      lastPushSeq !== null && isLegacyWallClockCheckpoint(lastPushSeq)
        ? null
        : lastPushSeq;
    if (baseline === null) return true;
    return BigInt(pushSeq) === BigInt(baseline) + 1n;
  } catch {
    return false;
  }
}

export function isContiguousRange(
  lastPushSeq: string | null,
  pushSeq: string,
  coversFromPushSeq?: string
): boolean {
  if (isContiguousNext(lastPushSeq, pushSeq)) return true;
  if (coversFromPushSeq === undefined) return false;
  if (lastPushSeq === null || isLegacyWallClockCheckpoint(lastPushSeq)) {
    return true;
  }
  return (
    compareCheckpoint(lastPushSeq, pushSeq) < 0 &&
    (isContiguousNext(lastPushSeq, coversFromPushSeq) ||
      compareCheckpoint(lastPushSeq, coversFromPushSeq) >= 0)
  );
}

export async function readLastSyncedAtMs(
  db: Pick<SqlClient, 'query'>
): Promise<number | null> {
  const rows = await db.query(sql<{ readonly at: string | null }>`
    SELECT MAX(last_active_at) AS "at"
    FROM sync_engine_scope_meta
    WHERE deleted_at IS NULL
  `);
  const at = rows[0]?.at ?? null;
  if (at === null) return null;
  const ms = Date.parse(at);
  return Number.isFinite(ms) ? ms : null;
}

export async function readLastPushSeq(
  db: SqlClient,
  topic: string,
  clock: PushAppliedClock
): Promise<string | null> {
  const resolved = await retrySqlBounded<string | null>(4, async () => {
    const rows = await db.query(sql<{ last_push_seq: string }>`
      SELECT last_push_seq FROM sync_engine_push_applied
      WHERE topic = ${topic}
        AND deleted_at IS NULL
      LIMIT 1
    `);
    const raw = rows[0]?.last_push_seq ?? null;
    if (raw === null || !isLegacyWallClockCheckpoint(raw))
      return { done: true, value: raw };
    const ts = managedUpdatedAtIso(clock.now);
    const result = await db.run(sql`
      UPDATE sync_engine_push_applied
      SET deleted_at = ${ts}, updated_at = ${ts}
      WHERE topic = ${topic}
        AND last_push_seq = ${raw}
        AND deleted_at IS NULL
    `);
    return result.changes > 0 ? { done: true, value: null } : { done: false };
  });
  if (resolved === undefined)
    throw new Error('Concurrent legacy push sequence updates');
  return resolved;
}

export async function isPushSeqStale(
  db: SqlClient,
  topic: string,
  pushSeq: string,
  clock: PushAppliedClock
): Promise<boolean> {
  const prev = await readLastPushSeq(db, topic, clock);
  if (prev === null) return false;
  return compareCheckpoint(pushSeq, prev) <= 0;
}

export async function raiseScopeCheckpoints(
  db: SqlClient,
  scopeHashes: readonly string[],
  checkpoint: string,
  clock: PushAppliedClock
): Promise<void> {
  await runSqlChunks(scopeHashes, 200, async (chunk) => {
    for (let attempt = 0; attempt < 4; attempt++) {
      if (await raiseScopeChunk(db, chunk, checkpoint, clock)) return;
    }
    throw new Error('Concurrent scope checkpoint updates');
  });
}

async function raiseScopeChunk(
  db: SqlClient,
  scopeHashes: readonly string[],
  checkpoint: string,
  clock: PushAppliedClock
): Promise<boolean> {
  const rows = await db.query(sql<{
    scope_hash: string;
    last_checkpoint: string | null;
  }>`
    SELECT scope_hash, last_checkpoint FROM sync_engine_scope_meta
    WHERE scope_hash IN (${join(scopeHashes)})
      AND deleted_at IS NULL
  `);
  const behind = rows.filter(
    (row) =>
      row.last_checkpoint === null ||
      compareCheckpoint(checkpoint, row.last_checkpoint) > 0
  );
  if (behind.length === 0) return true;
  const unchanged = behind.map((row) =>
    row.last_checkpoint === null
      ? sql`(scope_hash = ${row.scope_hash} AND last_checkpoint IS NULL)`
      : sql`(scope_hash = ${row.scope_hash} AND last_checkpoint = ${row.last_checkpoint})`
  );
  const ts = managedUpdatedAtIso(clock.now);
  const result = await db.run(sql`
    UPDATE sync_engine_scope_meta
    SET last_checkpoint = ${checkpoint}, updated_at = ${ts}
    WHERE (${join(unchanged, ' OR ')})
      AND deleted_at IS NULL
  `);
  return result.changes === behind.length;
}

export function buildPushAppliedUpsertStatement(
  topic: string,
  pushSeq: string,
  nowIso: string
): Sql<unknown> | null {
  assert.ok(
    topic.length > 0,
    'sync_engine_push_applied topic must be non-empty'
  );
  assert.ok(
    pushSeq.length > 0,
    'sync_engine_push_applied sequence must be non-empty'
  );
  if (isLegacyWallClockCheckpoint(pushSeq)) {
    return null;
  }
  const id = topicRowId(topic);
  return sql`
    INSERT INTO sync_engine_push_applied (
      id, topic, last_push_seq, created_at, updated_at, deleted_at
    )
    VALUES (
      ${id},
      ${topic},
      ${pushSeq},
      ${nowIso},
      ${nowIso},
      ${null}
    )
    ON CONFLICT (id) DO UPDATE SET
      last_push_seq = excluded.last_push_seq,
      updated_at = excluded.updated_at,
      deleted_at = NULL
    WHERE sync_engine_push_applied.deleted_at IS NOT NULL
      OR CAST(sync_engine_push_applied.last_push_seq AS BIGINT) >= ${String(LEGACY_WALL_CLOCK_MIN)}
      OR CAST(sync_engine_push_applied.last_push_seq AS BIGINT) < CAST(excluded.last_push_seq AS BIGINT)
  `;
}

export async function recordPushApplied(
  db: SqlClient,
  topic: string,
  pushSeq: string,
  clock: PushAppliedClock
): Promise<void> {
  assert.ok(
    topic.length > 0,
    'sync_engine_push_applied topic must be non-empty'
  );
  assert.ok(
    pushSeq.length > 0,
    'sync_engine_push_applied sequence must be non-empty'
  );
  if (isLegacyWallClockCheckpoint(pushSeq)) {
    return;
  }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (await raisePushApplied(db, topic, pushSeq, clock)) return;
  }
  throw new Error(
    `sync_engine_push_applied: could not record ${pushSeq} for ${topic}`
  );
}

async function raisePushApplied(
  db: SqlClient,
  topic: string,
  pushSeq: string,
  clock: PushAppliedClock
): Promise<boolean> {
  const prev = await readLastPushSeq(db, topic, clock);
  if (prev !== null && compareCheckpoint(pushSeq, prev) <= 0) return true;
  const ts = managedUpdatedAtIso(clock.now);
  const id = topicRowId(topic);
  const updated = await db.run(sql`
    UPDATE sync_engine_push_applied SET
      last_push_seq = ${pushSeq},
      updated_at = ${ts},
      deleted_at = NULL
    WHERE id = ${id}
      AND (
        deleted_at IS NOT NULL
        OR CAST(last_push_seq AS BIGINT) < CAST(${pushSeq} AS BIGINT)
      )
  `);
  if (updated.changes > 0) return true;

  const inserted = await db.run(sql`
    INSERT INTO sync_engine_push_applied (
      id, topic, last_push_seq, created_at, updated_at, deleted_at
    )
    VALUES (
      ${id},
      ${topic},
      ${pushSeq},
      ${ts},
      ${ts},
      ${null}
    )
    ON CONFLICT (id) DO NOTHING
  `);
  return inserted.changes > 0;
}

export async function clearRemovedPushApplied(
  db: SqlClient,
  retainedTopics: ReadonlySet<string>,
  clock: PushAppliedClock
): Promise<void> {
  const ts = managedUpdatedAtIso(clock.now);
  const rows = await db.query(sql<{ topic: string }>`
    SELECT topic FROM sync_engine_push_applied
    WHERE deleted_at IS NULL
  `);
  const removed = rows
    .filter((row) => !retainedTopics.has(row.topic))
    .map((row) => row.topic);
  await runSqlChunks(removed, 200, async (chunk) => {
    await db.run(sql`
      UPDATE sync_engine_push_applied
      SET deleted_at = ${ts}, updated_at = ${ts}
      WHERE topic IN (${join(chunk)})
        AND deleted_at IS NULL
    `);
  });
}
