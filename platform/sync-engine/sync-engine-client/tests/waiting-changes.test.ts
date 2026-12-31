import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import type { StoredMutation } from '@platform/sync-engine-snapshots-client/stored-mutation-rows';
import {
  LONGEST_WAIT_MS,
  MAX_SENT_TOGETHER,
  restMs,
  sealChanges,
  sendableSince,
  sentTogether,
  waitsUntil,
} from '@platform/sync-engine-snapshots-client/waiting-changes';
import { addMark, MARK_WAITS_MS, openTallyDb, sendLetter } from './tally';

const NOW_MS = 10_000_000;

function change(seq: number, waits?: number | string): StoredMutation {
  return {
    id: `change-${String(seq)}`,
    name: 'addMark',
    args: '{}',
    client_id: 'client-1',
    seq,
    created_at: new Date(NOW_MS - 1_000).toISOString(),
    origin_traceparent: null,
    origin_session_id: null,
    origin_build_sha: null,
    waits_until:
      typeof waits === 'number'
        ? new Date(NOW_MS + waits).toISOString()
        : (waits ?? null),
  };
}

const AFTER_A_NOTE = { id: 'mark', after: 'start', marks: [1] };

test('a change waits as long as it says, and one that says nothing goes now', () => {
  expect(waitsUntil(addMark, AFTER_A_NOTE, NOW_MS)).toBe(
    new Date(NOW_MS + MARK_WAITS_MS).toISOString()
  );
  expect(waitsUntil(sendLetter, { id: 'letter' }, NOW_MS)).toBeNull();
});

test('no change may wait longer than the longest wait, or for part of a millisecond', () => {
  const waiting = (ms: number) => () =>
    waitsUntil(
      { ...addMark, sharedLater: { waitsMs: () => ms } },
      AFTER_A_NOTE,
      NOW_MS
    );
  expect(waiting(LONGEST_WAIT_MS)()).toBeString();
  for (const ms of [LONGEST_WAIT_MS + 1, 0.5, -1, Number.NaN])
    expect(waiting(ms)).toThrow();
});

test('the queue rests until the first change is due, and never for one that must go now', () => {
  expect(restMs([], NOW_MS)).toBe(0);
  expect(restMs([change(1, 9_000), change(2, 2_000)], NOW_MS)).toBe(2_000);
  expect(restMs([change(1, 9_000), change(2)], NOW_MS)).toBe(0);
  expect(restMs([change(1, 9_000), change(2, -1)], NOW_MS)).toBe(0);
});

test('a full queue does not wait', () => {
  const waiting = Array.from({ length: MAX_SENT_TOGETHER }, (_, seq) =>
    change(seq, 9_000)
  );
  expect(restMs(waiting.slice(1), NOW_MS)).toBe(9_000);
  expect(restMs(waiting, NOW_MS)).toBe(0);
});

test('a clock that went back or a time nobody can read never holds a change', () => {
  expect(restMs([change(1, LONGEST_WAIT_MS)], NOW_MS)).toBe(LONGEST_WAIT_MS);
  expect(restMs([change(1, LONGEST_WAIT_MS + 1)], NOW_MS)).toBe(0);
  expect(restMs([change(1, 'soon')], NOW_MS)).toBe(0);
});

test('changes that waited fill a request, changes that must go now travel in pairs', () => {
  const ids = (rows: readonly StoredMutation[]) =>
    sentTogether(rows).map(({ seq }) => seq);
  expect(ids([change(1), change(2), change(3)])).toEqual([1, 2]);
  expect(
    ids([change(1, 1), change(2), change(3, 1), change(4), change(5, -1)])
  ).toEqual([1, 2, 3, 4, 5]);
  expect(ids([change(1), change(2), change(3, 1), change(4)])).toEqual([
    1, 2, 3,
  ]);
});

test('a change is sent as it stands when it is closed, and not at all once another change took it in', async () => {
  const db = await openTallyDb();
  const [read, urgent] = [change(1, 9_000), change(2)];
  await db.run(sql`
    INSERT INTO sync_engine_mutations (
      id, name, args, client_id, seq, waits_until, created_at, updated_at, deleted_at
    ) VALUES (
      ${read.id}, ${read.name}, ${'{"steps":2}'}, ${read.client_id}, ${read.seq},
      ${read.waits_until ?? null}, ${'1970-01-01T03:00:00.000Z'},
      ${read.created_at}, ${null}
    )
  `);
  expect(await sealChanges(db, [read, urgent])).toEqual([
    {
      ...read,
      args: '{"steps":2}',
      created_at: '1970-01-01T03:00:00.000Z',
    },
    urgent,
  ]);
  const left = await db.query(sql<{ waits_until: string | null }>`
    SELECT waits_until FROM sync_engine_mutations
  `);
  expect(left).toEqual([{ waits_until: null }]);
  const joinedElsewhere = { ...read, id: 'gone' };
  expect(await sealChanges(db, [joinedElsewhere, urgent])).toEqual([urgent]);
  await db.disconnect();
});

test('only the time after the wait counts as a late upload', () => {
  expect(sendableSince(change(1), NOW_MS)).toBe(NOW_MS - 1_000);
  expect(sendableSince(change(1, -1), NOW_MS)).toBe(NOW_MS);
  expect(sendableSince({ ...change(1), created_at: 'soon' }, NOW_MS)).toBe(0);
});
