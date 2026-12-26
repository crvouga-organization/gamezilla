import { expect, test } from 'bun:test';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { usePrivateMatchData } from '@product/game-session-client/use-private-match-data';
import { createRoot, createSignal, flush, onCleanup } from 'solid-js';

function fixture() {
  return createRoot((dispose) => {
    const [owner, setOwner] = createSignal('alice');
    const [rows, setRows] = createSignal<readonly { id: string }[]>([]);
    type Read = NonNullable<Parameters<typeof usePrivateMatchData>[2]>;
    const opened = new Set<Parameters<Read>[0]>();
    let count = 0;
    const data = usePrivateMatchData(owner, rows, (query) => {
      count++;
      opened.add(query);
      onCleanup(() => opened.delete(query));
      return { rows: () => [], isLoading: () => false };
    });
    return {
      data,
      dispose,
      setOwner,
      setRows,
      opened,
      count: () => count,
    };
  });
}

test('private watches are restricted to loaded matches of the selected game', () => {
  const f = fixture();
  try {
    const rows = Array.from({ length: 300 }, (_, i) => ({ id: String(i) }));
    expect(f.count()).toBe(0);
    f.setRows(rows.slice(0, 100));
    flush();
    expect(f.count()).toBe(1);
    f.setRows(rows);
    flush();
    expect(f.count()).toBe(3);
    const ids = new Set(rows.map((row) => row.id));
    for (const read of f.opened) {
      const query = read();
      expect(query.sql).toContain('FROM chess_multiplayer_hands');
      expect(query.values[0]).toBe('alice');
      expect(query.values).toHaveLength(202);
      expect(query.values.slice(101)).toEqual(query.values.slice(0, 101));
      for (const id of query.values.slice(1, 101))
        expect(ids.delete(String(id))).toBe(true);
    }
    expect(ids.size).toBe(0);
    f.setOwner('');
    flush();
    expect(f.opened.size).toBe(0);
  } finally {
    f.dispose();
  }
});

test('the owner and selected IDs exclude other accounts, deleted rows and unloaded games', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  const f = fixture();
  await db.connect();
  try {
    await db.run(
      sql`CREATE TABLE chess_multiplayer_setups (game_id TEXT, setup TEXT, owner_id TEXT, deleted_at TEXT)`
    );
    await db.run(sql`INSERT INTO chess_multiplayer_setups VALUES
      ('a', 'mine', 'alice', NULL), ('a', 'other', 'bob', NULL),
      ('b', 'outside', 'alice', NULL), ('a', 'old', 'alice', 'removed')`);
    await db.run(
      sql`CREATE TABLE chess_multiplayer_hands (game_id TEXT, hand TEXT, owner_id TEXT, deleted_at TEXT)`
    );
    f.setRows([{ id: 'a' }]);

    flush();
    const [read] = f.opened;
    if (!read) throw new Error('missing page query');
    expect(await db.query(read())).toEqual([
      { game_id: 'a', setup: 'mine', hand: null },
    ]);
    f.setOwner('bob');
    flush();
    const [next] = f.opened;
    if (!next) throw new Error('missing new owner query');
    expect(await db.query(next())).toEqual([
      { game_id: 'a', setup: 'other', hand: null },
    ]);
  } finally {
    f.dispose();
    await db.disconnect();
  }
});
