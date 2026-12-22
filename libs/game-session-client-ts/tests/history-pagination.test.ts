import { expect, test } from 'bun:test';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import {
  createFinishedMatches,
  matchedResult,
} from '@libs/game-session-client-ts/use-game-records';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql, { bulk } from '@pkgs/sql-root-shared-ts/sql';
import { createRoot, createSignal, flush } from 'solid-js';

const OWNER = "alice' OR 1=1";

async function archive(ids: readonly string[]) {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  await db.run(sql`CREATE TABLE chess_multiplayer_games (
    id TEXT PRIMARY KEY, white_id TEXT, black_id TEXT DEFAULT 'bob', red_id TEXT, blue_id TEXT,
    time_control TEXT DEFAULT 'test/5+0', outcome TEXT DEFAULT 'draw', updated_at INTEGER, deleted_at TEXT,
    fen TEXT DEFAULT 'position', pgn TEXT DEFAULT '', revision INTEGER DEFAULT 1, turn TEXT DEFAULT '',
    reason TEXT, white_ms INTEGER, black_ms INTEGER, clock_at_ms INTEGER, paused_at_ms INTEGER,
    draw_offer_by TEXT, rematch_offer_by TEXT, rematch_of TEXT, white_rating TEXT, black_rating TEXT,
    white_rating_diff INTEGER, black_rating_diff INTEGER, setup_ready TEXT
  )`);
  await db.run(sql`INSERT INTO chess_multiplayer_games (id, white_id, updated_at)
    VALUES ${bulk(ids.map((id, index) => [id, OWNER, -index]))}`);
  await db.run(sql`INSERT INTO chess_multiplayer_games (id, white_id, time_control) VALUES
    ('500', 'other', 'test/5+0'), ('501', ${OWNER}, 'another/5+0')`);
  return db;
}

function watchHistory() {
  return createRoot((dispose) => {
    const [rows, setRows] = createSignal<readonly MultiplayerGame[]>([]);
    const [game, setGame] = createSignal('test');
    const [owner, setOwner] = createSignal(OWNER);
    const [saved, setSaved] = createSignal<readonly string[] | null>(null);
    const [loading, setLoading] = createSignal(true);
    let query:
      | Parameters<Parameters<typeof createFinishedMatches>[3]>[0]
      | undefined;
    const history = createFinishedMatches(
      owner,
      game,
      { namespace: () => (game() === 'original' ? '' : game() + '/'), saved },
      (read) => {
        query = read;
        return { isLoading: loading, rows };
      }
    );
    if (!query) throw new Error('History must subscribe to a query');
    return {
      dispose,
      setRows,
      setGame,
      setOwner,
      setSaved,
      setLoading,
      history,
      query,
      owner,
    };
  });
}

async function fixture(ids = Array.from({ length: 200 }, (_, i) => String(i))) {
  const db = await archive(ids);
  const watch = watchHistory();
  async function deliver() {
    watch.setLoading(true);
    flush();
    watch.setRows(await db.query(watch.query()));
    watch.setLoading(false);
    flush();
  }
  async function dispose() {
    watch.dispose();
    await db.disconnect();
  }
  await deliver();
  return { ...watch, dispose, deliver };
}

test('history binds every seat, clock pool and lookahead limit, filtering finished games before limiting', async () => {
  const f = await fixture();
  try {
    const query = f.query();
    const owner = f.owner();
    expect(query.values).toEqual([owner, owner, owner, owner, 'test/%', 101]);
    expect(query.sql.replace(/\s+/g, ' ').trim()).toBe(
      "SELECT * FROM chess_multiplayer_games WHERE (white_id = ? OR black_id = ? OR red_id = ? OR blue_id = ?) AND deleted_at IS NULL AND outcome <> 'ongoing' AND (time_control IS NULL OR time_control LIKE ?) ORDER BY updated_at DESC, id ASC LIMIT ?"
    );
    f.setGame('original');
    flush();
    expect(f.query().sql).toContain(
      'time_control IS NULL OR time_control NOT LIKE ?'
    );
    expect(f.query().values).toEqual([owner, owner, owner, owner, '%/%', 101]);
  } finally {
    await f.dispose();
  }
});

test('expanding a page keeps the first hundred visible, ignores duplicate requests and exhausts the last page', async () => {
  const f = await fixture();
  try {
    const { history } = f;
    expect(history.rows()).toHaveLength(100);
    expect(history.hasMore()).toBe(true);
    history.loadMore();
    f.setLoading(true);
    flush();
    expect(history.rows().at(-1)?.id).toBe('99');
    history.loadMore();
    expect(f.query().values.at(-1)).toBe(201);
    await f.deliver();
    expect(history.rows()).toHaveLength(200);
    expect(history.hasMore()).toBe(false);
    history.loadMore();
    expect(f.query().values.at(-1)).toBe(201);
  } finally {
    await f.dispose();
  }
});

test.each(['owner', 'game'])(
  'a new %s resets the limit and cannot inherit rows from a pending watch',
  async (scope) => {
    const f = await fixture();
    try {
      f.history.loadMore();
      flush();
      expect(f.query().values.at(-1)).toBe(201);
      f.setLoading(true);
      if (scope === 'owner') f.setOwner('other');
      else f.setGame('another');
      flush();
      expect(f.query().values.at(-1)).toBe(101);
      expect(f.history.rows()).toEqual([]);
      expect(f.history.hasMore()).toBe(false);
      await f.deliver();
      expect(f.history.rows().map((row) => row.id)).toEqual([
        scope === 'owner' ? '500' : '501',
      ]);
    } finally {
      await f.dispose();
    }
  }
);

test('saved history finds older games outside the normal page and paginates its own results', async () => {
  const f = await fixture(Array.from({ length: 401 }, (_, i) => String(i)));
  try {
    f.history.loadMore();
    flush();
    expect(f.query().values.at(-1)).toBe(201);
    const ids = Array.from({ length: 101 }, (_, i) => String(400 - i));
    f.setLoading(true);
    f.setSaved(ids);
    flush();
    expect(f.history.rows()).toEqual([]);
    expect(f.query().values.at(-1)).toBe(101);
    await f.deliver();
    expect(f.history.rows()).toHaveLength(100);
    expect(f.history.rows()[0]?.id).toBe('300');
    expect(f.history.rows().at(-1)?.id).toBe('399');
    expect(f.history.hasMore()).toBe(true);
    f.history.loadMore();
    f.setLoading(true);
    flush();
    expect(f.history.rows()).toHaveLength(100);
    expect(f.query().values.at(-1)).toBe(201);
    await f.deliver();
    expect(f.history.rows()).toHaveLength(101);
    expect(f.history.rows().at(-1)?.id).toBe('400');
    expect(f.history.hasMore()).toBe(false);
    f.setLoading(true);
    f.setSaved(null);
    flush();
    expect(f.history.rows()).toEqual([]);
    expect(f.query().values.at(-1)).toBe(101);
    expect(f.query().values.slice(5, -1)).toEqual([]);
    await f.deliver();
    expect(f.history.rows()[0]?.id).toBe('0');
    expect(f.history.hasMore()).toBe(true);
  } finally {
    await f.dispose();
  }
});

test('switching accounts or clearing the last bookmark cannot expose earlier saved results', async () => {
  const f = await fixture();
  try {
    const normal = f.query().sql;
    const ids = ['19', '500', '501', "id' OR 1=1"];
    f.setSaved(ids);
    await f.deliver();
    expect(f.query().sql).not.toContain("id' OR 1=1");
    expect(f.history.rows().map((row) => row.id)).toEqual(['19']);
    f.setLoading(true);
    f.setOwner('other');
    flush();
    expect(f.history.rows()).toEqual([]);
    expect(f.history.hasMore()).toBe(false);
    expect(f.query().values.slice(0, 4)).toEqual(Array(4).fill('other'));
    await f.deliver();
    expect(f.history.rows().map((row) => row.id)).toEqual(['500']);
    f.setLoading(true);
    f.setSaved([]);
    flush();
    expect(f.history.rows()).toEqual([]);
    expect(f.query().sql).not.toBe(normal);
    await f.deliver();
    expect(f.history.rows()).toEqual([]);
    expect(f.history.hasMore()).toBe(false);
    f.history.loadMore();
    expect(f.query().values.at(-1)).toBe(101);
  } finally {
    await f.dispose();
  }
});

test('saved match IDs separate literal pipes from percent escapes and never match neighboring IDs', async () => {
  const ids = ['a|b', 'a%7Cb', 'a%257Cb', 'a"b', 'a\\b', "id' OR 1=1"];
  const f = await fixture(['a', 'b', 'xa|b', 'a|by', ...ids]);
  try {
    for (const id of ids) {
      f.setSaved([id]);
      await f.deliver();
      expect(f.history.rows().map((row) => row.id)).toEqual([id]);
    }
    f.setSaved([...ids, ...ids]);
    await f.deliver();
    expect(f.history.rows().map((row) => row.id)).toEqual(ids);
    expect(f.query().values.slice(5, -1)).toHaveLength(1);
  } finally {
    await f.dispose();
  }
});

test('history lists the players who shared a win as its winners', () => {
  const sides = ['white', 'black', 'red'] as const;
  expect(
    matchedResult({ outcome: 'draw', winners: 'white,red' }, sides)
  ).toEqual({ result: 'won', winners: ['white', 'red'] });
  expect(matchedResult({ outcome: 'draw' }, sides)).toEqual({
    result: 'draw',
    winners: sides,
  });
});
