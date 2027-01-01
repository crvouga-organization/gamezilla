import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { sha256Hex } from '@platform/sync-engine-shared/canonical';
import { commandReceiptId } from '@product/game-matchmaking-shared/durable-names';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { openConformanceDb } from '@product/permissions-shared/world';

test('compact command IDs preserve exact replay checks alongside old receipts', async () => {
  const db = await openConformanceDb([...MULTIPLAYER_TABLES]);
  try {
    const games = new MultiplayerGameRepository(db);
    const owner = '118665c9-e1de-46b7-bc48-a26c03f85082';
    const request = 'resign-match-b54a63f6d527522c5266f5186b0e712b';
    const oldId = JSON.stringify([owner, 'old']);
    await db.run(sql`
      INSERT INTO chess_multiplayer_commands (id, owner_id, request_id, game_id, kind)
      VALUES (${oldId}, ${owner}, ${'old'}, ${'game'}, ${'resign'})
    `);
    await db.run(sql`
      INSERT INTO chess_multiplayer_commands (id, owner_id, request_id, game_id, kind)
      VALUES (${'0123456789abcdef0123456789abcdef'}, ${owner}, ${'hex'}, ${'game'}, ${'resign'})
    `);
    await games.remember(owner, request, 'game', 'resign');
    await games.remember('bob', request, 'other', 'abort');
    const rows = await db.query(sql<{ id: string }>`
      SELECT id FROM chess_multiplayer_commands WHERE request_id = ${request}
    `);
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    for (const id of ['old', 'hex', request]) {
      expect(await games.repeated(owner, id, 'game', 'resign')).toBe(true);
      await expect(
        games.repeated(owner, id, 'other', 'resign')
      ).rejects.toMatchObject({ code: 'CHESS_REQUEST_REUSED' });
      await expect(
        games.repeated(owner, id, 'game', 'abort')
      ).rejects.toMatchObject({ code: 'CHESS_REQUEST_REUSED' });
    }
    expect(await games.repeated('bob', request, 'other', 'abort')).toBe(true);
    await expect(
      games.remember(owner, 'old', 'game', 'resign')
    ).rejects.toThrow();
  } finally {
    await db.disconnect();
  }
});

test('command keys retain every byte of the previous 128-bit digest', () => {
  for (const pair of [
    ['alice', 'one'],
    ['😀', 'a:"b'],
    ['a:b', 'c'],
    ['a', 'b:c'],
  ] as const) {
    const id = commandReceiptId(pair[0], pair[1]);
    const bytes = atob(id.replaceAll('-', '+').replaceAll('_', '/') + '==');
    const hex = Array.from(bytes, (c) =>
      c.charCodeAt(0).toString(16).padStart(2, '0')
    ).join('');
    expect(hex).toBe(sha256Hex(JSON.stringify(pair)).slice(0, 32));
  }
});
