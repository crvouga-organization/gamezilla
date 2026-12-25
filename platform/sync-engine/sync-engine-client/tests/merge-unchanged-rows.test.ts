import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { ensureFrameworkSchema } from '@platform/sync-engine-client/local-schema';
import {
  applyFullMerge,
  applyRowImages,
} from '@platform/sync-engine-client/merge';
import { createTableChangeBus } from '@platform/sync-engine-client/table-change-bus';
import { createTableChangeSqlClient } from '@platform/sync-engine-client/table-change-sql-client';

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
