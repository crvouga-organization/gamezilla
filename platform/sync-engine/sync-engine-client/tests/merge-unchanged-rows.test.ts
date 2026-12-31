import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import {
  applyFullMerge,
  applyRowImages,
} from '@platform/sync-engine-client/merge';
import { createTableChangeSqlClient } from '@platform/sync-engine-client/table-change-sql-client';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import serveMerge from '@platform/sync-engine-wire-client/sync-merge-plan.actor';
import { stopMergePreparation } from '../src/result-merge';

const puzzleBoards = defineTable({
  domain: 'puzzle',
  name: 'puzzle_boards',
  columns: { title: 'text', definition: 'text' },
});

const board = (definition: string) => ({
  id: 'river',
  created_at: '2026-12-17T10:00:00.000Z',
  updated_at: '2026-12-17T10:00:00.000Z',
  deleted_at: null,
  title: 'River',
  definition,
});

async function arrange() {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await ensureFrameworkSchema(db);
  await reconcileSqliteSchema(db, registerTables([puzzleBoards]));
  const bus = createTableChangeBus();
  const changes: string[] = [];
  bus.subscribe((tables) => changes.push(...tables));
  let id = 0;
  const deps = {
    db: createTableChangeSqlClient(db, bus),
    bus,
    clientId: 'phone',
    registry: {},
    env: {
      actorId: 'alice',
      accountId: 'alice',
      deviceId: 'phone',
      isAnon: false,
      now: () => new Date('2026-12-17T10:00:01.000Z'),
      createId: () => `id-${++id}`,
    },
  };
  return {
    db,
    deps,
    boardChanges: () => changes.filter((t) => t === 'puzzle_boards').length,
  };
}

// regression: unchanged-synced-rows-reread-during-play
test('rows the device already holds are not announced as changed', async () => {
  const { db, deps, boardChanges } = await arrange();
  try {
    let checkpoint = 0;
    const merge = (definition: string) =>
      applyFullMerge(deps, {
        scopeHash: 'boards',
        checkpoint: `2026-12-17T10:00:0${++checkpoint}.000Z`,
        hash: definition,
        tables: { puzzle_boards: [board(definition)] },
      });
    await merge('a');
    expect(boardChanges()).toBeGreaterThan(0);

    const held = boardChanges();
    await merge('a');
    await applyRowImages(deps, { puzzle_boards: [board('a')] });
    expect(boardChanges()).toBe(held);

    await merge('b');
    expect(boardChanges()).toBeGreaterThan(held);
    expect(
      await db.query(
        sql<{ definition: string }>`SELECT definition FROM puzzle_boards`
      )
    ).toEqual([{ definition: 'b' }]);
  } finally {
    await db.disconnect();
  }
});

// regression: an-answer-without-times-replaced-the-held-ones
test('an answer that leaves out the times keeps the ones the device holds', async () => {
  const { db, deps, boardChanges } = await arrange();
  const withoutTimes = (id: string, definition: string) => ({
    id,
    title: 'River',
    definition,
    deleted_at: null,
  });
  try {
    let checkpoint = 0;
    const merge = (...rows: readonly Record<string, unknown>[]) =>
      applyFullMerge(deps, {
        scopeHash: 'boards',
        checkpoint: `2026-12-17T10:00:0${++checkpoint}.000Z`,
        hash: String(checkpoint),
        tables: { puzzle_boards: rows },
      });
    await merge(board('a'));
    const held = boardChanges();
    await merge(withoutTimes('river', 'a'));
    expect(boardChanges()).toBe(held);

    await merge(withoutTimes('river', 'b'), withoutTimes('lake', 'c'));
    const { created_at: before } = board('a');
    const arrived = deps.env.now().toISOString();
    expect(
      await db.query(
        sql<
          Record<string, unknown>
        >`SELECT id, definition, created_at, updated_at FROM puzzle_boards ORDER BY id DESC`
      )
    ).toEqual([
      {
        id: 'river',
        definition: 'b',
        created_at: before,
        updated_at: before,
      },
      {
        id: 'lake',
        definition: 'c',
        created_at: arrived,
        updated_at: arrived,
      },
    ]);
  } finally {
    await db.disconnect();
  }
});

test.each(['remote', 'broken', 'local'])(
  'large merges preserve values, timestamps and stale fences (%s)',
  async (mode) => {
    const { db, deps } = await arrange();
    let calls = 0;
    const uninstall = installActorHost((name) => {
      if (name !== 'sync-merge-plan' || mode === 'local') return null;
      calls++;
      const [caller, server] = localPorts();
      if (mode === 'broken')
        server.listen(
          () => server.close(),
          () => undefined
        );
      else serveMerge(server);
      return caller;
    });
    try {
      const rows = Array.from({ length: 1200 }, (_, index) => ({
        id: `board-${index}`,
        title: `title-${index}`,
        definition: { index },
        extra: true,
      }));
      const input = {
        scopeHash: 'many',
        hash: 'many',
        checkpoint: '2026-12-17T10:00:02.000Z',
        tables: { puzzle_boards: rows },
      };
      expect(await applyFullMerge(deps, input)).toBe('applied');
      expect(calls).toBe(mode === 'local' ? 0 : 1);
      const selected = await db.query(
        sql<{
          id: string;
          title: string;
          definition: string;
          created_at: string;
        }>`SELECT id,title,definition,created_at FROM puzzle_boards ORDER BY id`
      );
      expect(selected).toHaveLength(rows.length);
      for (const item of selected) {
        const index = Number(item.id.slice(6));
        expect(item.title).toBe(`title-${index}`);
        expect(item.definition).toBe(JSON.stringify({ index }));
        expect(item.created_at).toBe(deps.env.now().toISOString());
      }
      expect(
        await applyFullMerge(deps, { ...input, isCurrent: () => false })
      ).toBe('stale');
    } finally {
      stopMergePreparation(deps.db);
      uninstall();
      await db.disconnect();
    }
  }
);
