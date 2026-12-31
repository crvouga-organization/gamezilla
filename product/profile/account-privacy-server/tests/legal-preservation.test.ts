import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { writeUtf8 } from '@platform/object-store-shared/helpers';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { LegalPreservation } from '@product/account-privacy-server/legal-preservation';
import { ACCOUNT_PRIVACY_TABLES } from '@product/account-privacy-shared/tables';

const NOW = '2026-12-01T00:00:00.000Z';
const REASON = {
  accountId: 'alice',
  category: 'games',
  purpose: 'Evidence for the open account dispute',
  endCondition: 'The account dispute is finally resolved',
};

const ROOMS: RoomServicePort = {
  read: async () => ({}),
  hasAuthority: async () => false,
  setAvailability: async () => undefined,
  send: async () => ({ ok: true, state: {} }),
  disconnect: async () => undefined,
  sendAndDisconnect: async () => ({ ok: true, state: {} }),
  eraseIdentity: async () => undefined,
};

test('what the law asks for is kept with its reason, also from rooms already put away', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(
      db,
      registerTables([...ACCOUNT_PRIVACY_TABLES])
    );
    const files = new ObjectStoreImplInMemory();
    await writeUtf8(
      files,
      'rooms/game/over.json',
      JSON.stringify({ moves: 'kept' }),
      'application/json'
    );
    const preservation = new LegalPreservation(db, {
      rooms: ROOMS,
      objectStore: files,
      clock: { now: () => Date.parse(NOW) },
      createId: () => 'preserved',
      contributions: [
        {
          name: 'games',
          tables: [],
          withdrawalStatus: 'immediate',
          snapshot: async (_ctx, rooms) => [
            await rooms.read('game:over'),
            await rooms.read('game:live'),
          ],
          withdraw: async () => undefined,
          erase: async () => undefined,
        },
      ],
    });
    await expect(
      preservation.preserve({ ...REASON, purpose: ' ' })
    ).rejects.toThrow('specific purpose');
    await expect(
      preservation.preserve({ ...REASON, category: 'unknown' })
    ).rejects.toThrow('must name the information');

    await preservation.preserve(REASON);
    expect(await preservation.review('alice', 'product promotion')).toEqual([]);
    expect(await preservation.review('alice', 'legal preservation')).toEqual([
      {
        purpose: REASON.purpose,
        end_condition: REASON.endCondition,
        category: 'games',
        preserved_data: JSON.stringify([{ moves: 'kept' }, {}]),
      },
    ]);
    await preservation.release('alice');
    expect(await preservation.review('alice', 'legal preservation')).toEqual(
      []
    );
  } finally {
    await db.disconnect();
  }
});
