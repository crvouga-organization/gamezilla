import { expect, test } from 'bun:test';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { ensureFrameworkSchema } from '@pkgs/sync-engine-client-ts/local-schema';
import {
  applyFullMerge,
  applyRowImages,
} from '@pkgs/sync-engine-client-ts/merge';
import { createTableChangeBus } from '@pkgs/sync-engine-client-ts/table-change-bus';
import { createTableChangeSqlClient } from '@pkgs/sync-engine-client-ts/table-change-sql-client';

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
