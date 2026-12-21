import { describe, expect, test } from 'bun:test';

import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { closeStoppedOpenSessionsMutation } from '@libs/spaces-shared-ts/close-stopped-open-sessions-mutation';
import { SPACE_MUTATIONS } from '@libs/spaces-shared-ts/mutations';
import { stopSpace } from '@libs/spaces-shared-ts/space-mutation-helpers';
import {
  isSpaceStopped,
  spaceStoppedAt,
} from '@libs/spaces-shared-ts/space-participation-policy';
import { SPACES_TABLES } from '@libs/spaces-shared-ts/tables';
import { OUTBOX_TABLES } from '@pkgs/outbox-shared-ts/tables';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { MutationEnv } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { wrapMutationDb } from '@pkgs/sync-engine-shared-ts/wrap-mutation-db';

const HOST = 'host-device';
const NOW = '2026-09-19T08:00:00.000Z';
const EARLIER = '2026-09-01T08:00:00.000Z';

const env: MutationEnv = {
  actorId: HOST,
  deviceId: HOST,
  accountId: null,
  isAnon: true,
  now: () => new Date(NOW),
  serverNow: () => new Date(NOW),
  createId: () => 'minted-id',
};

type Stored = {
  readonly stopped_at: string | null;
  readonly ended_at: string | null;
};

async function seed(
  db: SqlClient,
  columns: { stopped: string | null; ended: string | null }
): Promise<void> {
  await db.run(sql`
    INSERT INTO spaces (
      id, host_id, host_member_id, host_account_id, visibility,
      stopped_at, ended_at, created_at, updated_at, deleted_at
    ) VALUES (
      ${'s1'}, ${HOST}, ${HOST}, ${null}, ${'public'},
      ${columns.stopped}, ${columns.ended}, ${EARLIER}, ${EARLIER}, ${null}
    )
  `);
}

async function stored(db: SqlClient): Promise<Stored> {
  const rows = await db.query(
    sql<Stored>`SELECT stopped_at, ended_at FROM spaces WHERE id = ${'s1'}`
  );
  const row = rows[0];
  if (row === undefined) throw new Error('no space');
  return row;
}

async function stop(db: SqlClient): Promise<void> {
  await db.transaction(async (txc) => {
    const { tx } = wrapMutationDb(txc, env);
    await stopSpace(tx, env, 's1');
  });
}

async function withDb(run: (db: SqlClient) => Promise<void>): Promise<void> {
  const db = await openConformanceDb([...SPACES_TABLES, ...OUTBOX_TABLES]);
  try {
    await run(db);
  } finally {
    await db.disconnect();
  }
}

describe('stopping a space keeps the old column beside the new one', () => {
  test('writes the stop time to both columns', () =>
    withDb(async (db) => {
      await seed(db, { stopped: null, ended: null });
      await stop(db);
      expect(await stored(db)).toEqual({ stopped_at: NOW, ended_at: NOW });
    }));

  test('a row only an older writer stopped is healed, not restamped', () =>
    withDb(async (db) => {
      await seed(db, { stopped: null, ended: EARLIER });
      await stop(db);
      expect(await stored(db)).toEqual({
        stopped_at: EARLIER,
        ended_at: EARLIER,
      });
    }));

  test('stopping twice keeps the first stop time', () =>
    withDb(async (db) => {
      await seed(db, { stopped: null, ended: null });
      await stop(db);
      await db.run(
        sql`UPDATE spaces SET stopped_at = ${EARLIER}, ended_at = ${EARLIER}`
      );
      await stop(db);
      expect(await stored(db)).toEqual({
        stopped_at: EARLIER,
        ended_at: EARLIER,
      });
    }));
});

describe('reading a stopped space', () => {
  test('either column marks it stopped', () => {
    expect(isSpaceStopped({ stopped_at: NOW, ended_at: null })).toBe(true);
    expect(isSpaceStopped({ stopped_at: null, ended_at: NOW })).toBe(true);
    expect(isSpaceStopped({ stopped_at: null, ended_at: null })).toBe(false);
    expect(isSpaceStopped(null)).toBe(false);
  });

  test('the new column wins when both are set', () => {
    expect(spaceStoppedAt({ stopped_at: NOW, ended_at: EARLIER })).toBe(NOW);
    expect(spaceStoppedAt({ stopped_at: null, ended_at: EARLIER })).toBe(
      EARLIER
    );
  });
});

describe('mutations queued by older clients', () => {
  test('every legacy name still runs the same behaviour as its new name', () => {
    const byName = new Map(SPACE_MUTATIONS.map((m) => [m.name, m]));
    for (const [legacy, current] of [
      ['createSpace', 'startSpace'],
      ['endSpace', 'stopSpace'],
      ['closeEndedOpenSessions', 'closeStoppedOpenSessions'],
    ] as const) {
      const old = byName.get(legacy);
      const next = byName.get(current);
      expect(old).toBeDefined();
      expect(next).toBeDefined();
      expect(old?.run).toBe(next?.run);
    }
  });
});

async function seedOpenSession(
  db: SqlClient,
  id: string,
  deviceId = HOST
): Promise<void> {
  await db.run(sql`
    INSERT INTO spaces_open_sessions (
      id, space_id, device_id, opened_at, join_announced,
      participation_revision, created_at, updated_at, deleted_at
    ) VALUES (
      ${id}, ${'s1'}, ${deviceId}, ${EARLIER}, ${true},
      ${1}, ${EARLIER}, ${EARLIER}, ${null}
    )
  `);
}

async function recordOpenSessionUpdates(
  db: SqlClient,
  run: (tx: ReturnType<typeof wrapMutationDb>['tx']) => Promise<void>
): Promise<readonly string[]> {
  const statements: string[] = [];
  await db.transaction(async (txc) => {
    const { tx } = wrapMutationDb(txc, env);
    await run({
      ...tx,
      run: (query) => {
        statements.push(query.sql);
        return tx.run(query);
      },
    });
  });
  return statements.filter((s) => s.includes('UPDATE spaces_open_sessions'));
}

async function liveOpenSessions(db: SqlClient): Promise<readonly string[]> {
  const rows = await db.query(
    sql<{ id: string }>`
      SELECT id FROM spaces_open_sessions WHERE deleted_at IS NULL
    `
  );
  return rows.map((row) => row.id);
}

type WrappedTx = ReturnType<typeof wrapMutationDb>['tx'];

const runStop = (tx: WrappedTx) => stopSpace(tx, env, 's1');
const runCloseStopped = (tx: WrappedTx) =>
  closeStoppedOpenSessionsMutation.run({ tx, env }, {});

async function openSessionIndexDefs(db: SqlClient): Promise<readonly string[]> {
  const indexes = await db.query(sql<{ sql: string | null }>`
    SELECT sql
    FROM sqlite_master
    WHERE type = 'index' AND tbl_name = 'spaces_open_sessions' AND sql IS NOT NULL
  `);
  return indexes.map((row) => row.sql ?? '');
}

const hasSpacePartialIndex = (def: string): boolean =>
  def.includes('(space_id)') && def.includes('WHERE deleted_at IS NULL');

const hasDeviceSpaceUniqueIndex = (def: string): boolean =>
  def.includes('UNIQUE INDEX') && def.includes('(device_id, space_id)');

describe('closing open sessions avoids scanning all stopped spaces', () => {
  test('stopSpace closes only sessions for the stopped space', () =>
    withDb(async (db) => {
      await seed(db, { stopped: null, ended: null });
      await seedOpenSession(db, 'os-1');
      const updates = await recordOpenSessionUpdates(db, runStop);
      expect(updates).toHaveLength(1);
      expect(updates[0]).toContain('WHERE space_id =');
      expect(updates[0]).not.toContain('SELECT id FROM spaces');
      expect(await liveOpenSessions(db)).toEqual([]);
    }));

  test('closeStoppedOpenSessions probes spaces with EXISTS instead of IN and scopes to the caller device', () =>
    withDb(async (db) => {
      await seed(db, { stopped: EARLIER, ended: EARLIER });
      await seedOpenSession(db, 'os-2', HOST);
      await seedOpenSession(db, 'os-other', 'other-device');
      const updates = await recordOpenSessionUpdates(db, runCloseStopped);
      expect(updates).toHaveLength(1);
      expect(updates[0]).toContain('EXISTS');
      expect(updates[0]).toContain('device_id =');
      expect(updates[0]).not.toContain('space_id IN');
      expect(await liveOpenSessions(db)).toEqual(['os-other']);
    }));

  test('spaces_open_sessions reconciles indexes on (space_id) WHERE deleted_at IS NULL and (device_id, space_id)', () =>
    withDb(async (db) => {
      const defs = await openSessionIndexDefs(db);
      expect(defs.some(hasSpacePartialIndex)).toBe(true);
      expect(defs.some(hasDeviceSpaceUniqueIndex)).toBe(true);
    }));
});
