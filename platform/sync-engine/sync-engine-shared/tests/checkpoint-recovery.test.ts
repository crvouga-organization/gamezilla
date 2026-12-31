import { expect, spyOn, test } from 'bun:test';
import { createRecordingSqlClient } from '@platform/db-schema-shared/fake-sql-client';

import { acknowledgeWriteRejectionMutation as acknowledge } from '@platform/sync-engine-shared/acknowledge-write-rejection';
import {
  buildPushAppliedUpsertStatement,
  clearRemovedPushApplied,
  compareCheckpoint,
  isContiguousNext,
  isPushSeqStale,
  raiseScopeCheckpoints,
  readLastPushSeq,
  readLastSyncedAtMs,
  recordPushApplied,
} from '@platform/sync-engine-shared/push-applied';
import {
  parseStandardSchema,
  schemaIssuesToFailures,
} from '@platform/sync-engine-shared/standard-schema';

const clock = { now: () => 1000 };
const ts = '1970-01-01T00:00:01.000Z';
const applied = { changes: 1, lastInsertRowid: 0 };
const conflict = { changes: 0, lastInsertRowid: 0 };

test('sync recovery uses the latest live scope and ignores missing or invalid timestamps', async () => {
  const db = createRecordingSqlClient();
  const read = spyOn(db, 'query')
    .mockResolvedValueOnce([{ at: ts }])
    .mockResolvedValueOnce([{ at: null }])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ at: 'invalid' }]);
  expect(await readLastSyncedAtMs(db)).toBe(1000);
  const query = read.mock.calls[0]?.[0].sql;
  expect(query).toContain('MAX(last_active_at)');
  expect(query).toContain('deleted_at IS NULL');
  expect(await readLastSyncedAtMs(db)).toBeNull();
  expect(await readLastSyncedAtMs(db)).toBeNull();
  expect(await readLastSyncedAtMs(db)).toBeNull();
});

test('overlapping scope raises recheck a conflicting fence and only retry when still behind', async () => {
  for (const newer of ['9', '11']) {
    const db = createRecordingSqlClient();
    const read = spyOn(db, 'query')
      .mockResolvedValueOnce([
        { scope_hash: 'both', last_checkpoint: '2' },
        { scope_hash: 'new', last_checkpoint: null },
        { scope_hash: 'ahead', last_checkpoint: '100' },
      ])
      .mockResolvedValueOnce([
        { scope_hash: 'both', last_checkpoint: newer },
        { scope_hash: 'new', last_checkpoint: '10' },
        { scope_hash: 'ahead', last_checkpoint: '100' },
      ]);
    const write = spyOn(db, 'run').mockResolvedValue(applied);
    await raiseScopeCheckpoints(db, ['both', 'new', 'ahead'], '10', clock);
    expect(read).toHaveBeenCalledTimes(2);
    const initial = write.mock.calls[0]?.[0];
    expect(initial?.sql).toContain('scope_hash = ? AND last_checkpoint = ?');
    expect(initial?.sql).toContain(
      'scope_hash = ? AND last_checkpoint IS NULL'
    );
    expect(initial?.sql).toContain('deleted_at IS NULL');
    expect(initial?.values).toEqual(['10', ts, 'both', '2', 'new']);
    expect(write).toHaveBeenCalledTimes(newer === '9' ? 2 : 1);
    if (newer === '9')
      expect(write.mock.calls[1]?.[0].values).toEqual(['10', ts, 'both', '9']);
  }
});

test('contention is bounded and a failed update is never reported as applied', async () => {
  const db = createRecordingSqlClient();
  const read = spyOn(db, 'query').mockResolvedValue([
    { scope_hash: 'scope', last_checkpoint: '8' },
  ]);
  await expect(
    raiseScopeCheckpoints(db, ['scope'], '9', clock)
  ).rejects.toThrow('Concurrent scope checkpoint updates');
  expect(read).toHaveBeenCalledTimes(4);
  expect(db.runCalls).toHaveLength(4);
  read.mockResolvedValue([{ last_push_seq: '1000000000000000' }]);
  await expect(readLastPushSeq(db, 'notes', clock)).rejects.toThrow(
    'Concurrent legacy push sequence updates'
  );
  read.mockResolvedValue([]);
  await expect(recordPushApplied(db, 'notes', '12', clock)).rejects.toThrow(
    'could not record'
  );
});

test('legacy cleanup compares the observed value before removing an obsolete sequence and rereads a competing reset', async () => {
  const db = createRecordingSqlClient();
  const legacy = '1000000000000000';
  spyOn(db, 'query')
    .mockResolvedValueOnce([{ last_push_seq: legacy }])
    .mockResolvedValueOnce([{ last_push_seq: '12' }])
    .mockResolvedValueOnce([{ last_push_seq: legacy }]);
  const write = spyOn(db, 'run')
    .mockResolvedValueOnce(conflict)
    .mockResolvedValueOnce(applied);
  expect(await readLastPushSeq(db, 'notes', clock)).toBe('12');
  expect(write.mock.calls[0]?.[0].sql).toContain('AND last_push_seq = ?');
  expect(write.mock.calls[0]?.[0].values).toEqual([ts, ts, 'notes', legacy]);
  expect(await readLastPushSeq(db, 'notes', clock)).toBeNull();
});

test('a competing topic insert is reread before a late writer can overwrite it', async () => {
  const db = createRecordingSqlClient();
  const read = spyOn(db, 'query')
    .mockResolvedValueOnce([])
    .mockResolvedValue([{ last_push_seq: '10' }]);
  await recordPushApplied(db, 'notes', '9', clock);
  expect(read).toHaveBeenCalledTimes(2);
  expect(db.runCalls).toHaveLength(2);
  expect(db.runCalls[0]?.sql).toContain(
    'CAST(last_push_seq AS BIGINT) < CAST(? AS BIGINT)'
  );
  expect(db.runCalls[1]?.sql).toContain('ON CONFLICT (id) DO NOTHING');
  expect(await isPushSeqStale(db, 'notes', '10', clock)).toBe(true);
  expect(await isPushSeqStale(db, 'notes', '11', clock)).toBe(false);
  await recordPushApplied(db, 'notes', '1000000000000000', clock);
  expect(db.runCalls).toHaveLength(2);
  const write = spyOn(db, 'run').mockResolvedValueOnce(applied);
  await recordPushApplied(db, 'notes', '11', clock);
  expect(write.mock.calls[0]?.[0].values).toEqual(['11', ts, 'notes', '11']);
});

test('subscription cleanup batches removed topics without deleting retained cursors', async () => {
  const db = createRecordingSqlClient();
  const stale = Array.from({ length: 201 }, (_, i) => ({
    topic: 'stale-' + i,
  }));
  spyOn(db, 'query').mockResolvedValue([...stale, { topic: 'keep' }]);
  await clearRemovedPushApplied(db, new Set(['keep']), clock);
  expect(db.runCalls).toHaveLength(2);
  expect(db.runCalls.flatMap((q) => q.values.slice(2))).toEqual(
    stale.map((row) => row.topic)
  );
});

test('gaps and duplicates are distinct from the first delivery after a legacy checkpoint', () => {
  expect(isContiguousNext(null, '84')).toBe(true);
  expect(isContiguousNext('1000000000000000', '84')).toBe(true);
  expect(isContiguousNext('9', '10')).toBe(true);
  for (const next of ['7', '9', '11', 'broken'])
    expect(isContiguousNext('9', next)).toBe(false);
  expect(compareCheckpoint('9007199254740993', '9007199254740992')).toBe(1);
  expect(compareCheckpoint('00012', '12')).toBe(0);
  expect(compareCheckpoint('c', 'd')).toBe(-1);
});

test('acknowledgement is conditional on the originating device and an active, unacknowledged rejection', async () => {
  const db = createRecordingSqlClient();
  const env = {
    actorId: 'alice',
    deviceId: 'phone',
    accountId: 'alice',
    isAnon: false,
    now: () => new Date(1000),
    createId: () => 'id',
  };
  await acknowledge.run({ env, tx: db }, { mutationId: 'a' });
  expect(db.runCalls[0]?.values).toEqual([1, ts, 'a', 'phone', 0]);
  expect(db.runCalls[0]?.sql).toContain('AND client_id = ?');
  expect(db.runCalls[0]?.sql).toContain('AND acknowledged = ?');
  expect(db.runCalls[0]?.sql).toContain('AND deleted_at IS NULL');
  const parsed = await parseStandardSchema(acknowledge.args, {
    mutationId: 'a',
    deviceId: 'tablet',
  });
  expect(parsed).toEqual({ ok: true, value: { mutationId: 'a' } });
  for (const bad of [null, [], {}, { mutationId: '' }, { mutationId: 123 }]) {
    const result = await parseStandardSchema(acknowledge.args, bad);
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(
        schemaIssuesToFailures(result.issues, acknowledge.name)[0]
      ).toMatchObject({ code: 'INVALID_ARGS', rule: acknowledge.name });
  }
});

test('buildPushAppliedUpsertStatement skips legacy wall-clock checkpoints and guards monotonic raises', () => {
  expect(
    buildPushAppliedUpsertStatement('notes', '1000000000000000', ts)
  ).toBeNull();
  const stmt = buildPushAppliedUpsertStatement('notes', '14', ts);
  expect(stmt).not.toBeNull();
  expect(stmt?.sql).toContain('ON CONFLICT (id) DO UPDATE SET');
  expect(stmt?.sql).toContain(
    'CAST(sync_engine_push_applied.last_push_seq AS BIGINT) < CAST(excluded.last_push_seq AS BIGINT)'
  );
});
