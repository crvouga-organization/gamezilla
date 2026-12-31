import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { bootMigratedHarnessSqlite } from '@platform/sql-client-harness/boot-harness-sqlite';
import { Sql } from '@platform/sql-shared/sql';
import {
  myGameControls,
  saveGameControl,
} from '@product/game-session-app-module-shared/game-controls';
import { gameControls } from '@product/game-session-app-module-shared/tables';

test('a control follows the player across devices and never appears for an opponent', async () => {
  const { handle } = await bootMigratedHarnessSqlite({
    store: new ObjectStoreImplInMemory(),
    seedKey: 'game-controls-test',
    fingerprintSource: 'game-controls-v1',
    migrate: async ({ sqlClient }) => {
      await reconcileSqliteSchema(sqlClient, registerTables([gameControls]));
    },
  });
  try {
    const env = (actorId: string, deviceId: string) => ({
      actorId,
      deviceId,
      accountId: actorId,
      isAnon: false,
      now: () => new Date(0),
      createId: () => deviceId,
    });
    const read = async (actor: string) =>
      (
        await myGameControls.run(
          {
            env: env(actor, 'phone'),
            db: {
              query: (statement: Sql<unknown>) =>
                handle.sqlClient.query(
                  Sql.retype<Record<string, unknown>>(statement)
                ),
            },
          },
          {}
        )
      )['game_controls'];
    const ctx = { env: env('alice', 'laptop'), tx: handle.sqlClient };
    await saveGameControl.run(ctx, { control: 'chess-premoves', level: 0 });
    await saveGameControl.run(ctx, { control: 'volume', level: 50 });
    await saveGameControl.run(ctx, { control: 'volume', level: 25 });
    expect(await read('bob')).toEqual([]);
    expect(await read('alice')).toEqual([
      expect.objectContaining({ control: 'chess-premoves', level: 0 }),
      expect.objectContaining({ control: 'volume', level: 25 }),
    ]);
  } finally {
    await handle.stop();
  }
});
