import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql, { bulk } from '@platform/sql-shared/sql';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  createFinishedMatches,
  matchedResult,
} from '@product/game-session-client/use-game-records';
import { createRoot, createSignal, flush, onCleanup } from 'solid-js';

const OWNER = "alice' OR 1=1";

type RowSpec = {
  readonly id: string;
  readonly updated_at?: number | null;
  readonly white_id?: string;
  readonly black_id?: string;
  readonly red_id?: string | null;
  readonly blue_id?: string | null;
  readonly time_control?: string;
  readonly outcome?: string;
  readonly deleted_at?: string | null;
};

function row(
  id: string,
  updated_at: number | null,
  overrides: Partial<RowSpec> = {}
): RowSpec {
  return {
    id,
    updated_at,
    white_id: OWNER,
    black_id: 'bob',
    red_id: null,
    blue_id: null,
    time_control: 'test/5+0',
    outcome: 'draw',
    deleted_at: null,
    ...overrides,
  };
}

async function archive(specs: readonly RowSpec[]) {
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
  await db.run(sql`INSERT INTO chess_multiplayer_games
    (id, white_id, black_id, red_id, blue_id, time_control, outcome, updated_at, deleted_at)
    VALUES ${bulk(
      specs.map((spec) => [
        spec.id,
        spec.white_id ?? null,
        spec.black_id ?? null,
        spec.red_id ?? null,
        spec.blue_id ?? null,
        spec.time_control ?? null,
        spec.outcome ?? 'draw',
        spec.updated_at ?? null,
        spec.deleted_at ?? null,
      ])
    )}`);
  return db;
}

type PageEntry = {
  readonly query: Parameters<Parameters<typeof createFinishedMatches>[3]>[0];
  readonly setRows: (rows: readonly MultiplayerGame[]) => void;
  readonly setLoading: (loading: boolean) => void;
};

function watchHistory() {
  return createRoot((dispose) => {
    const [game, setGame] = createSignal('test');
    const [owner, setOwner] = createSignal(OWNER);
    const [saved, setSaved] = createSignal<readonly string[] | null>(null);
    const entries: PageEntry[] = [];
    const history = createFinishedMatches(
      owner,
      game,
      {
        namespace: () => (game() === 'original' ? '' : game() + '/'),
        saved,
      },
      (read) => {
        const [rows, setRows] = createSignal<readonly MultiplayerGame[]>([]);
        const [loading, setLoading] = createSignal(true);
        const entry: PageEntry = { query: read, setRows, setLoading };
        entries.push(entry);
        onCleanup(() => {
          const index = entries.indexOf(entry);
          if (index >= 0) entries.splice(index, 1);
        });
        return { isLoading: loading, rows };
      }
    );
    expect(entries).toHaveLength(1);
    return {
      dispose,
      entries,
      setGame,
      setOwner,
      setSaved,
      history,
      owner,
      game,
      saved,
    };
  });
}

async function deliverEntry(
  entry: PageEntry,
  db: Awaited<ReturnType<typeof archive>>
) {
  entry.setLoading(true);
  flush();
  entry.setRows(await db.query(entry.query()));
  entry.setLoading(false);
  flush();
}

function firstPageEntry(f: ReturnType<typeof watchHistory>): PageEntry {
  const expectedLength = 4 + 1 + (f.saved() === null ? 0 : 1) + 1;
  const candidates = f.entries.filter((entry) => {
    const values = entry.query().values;
    return (
      values.length === expectedLength &&
      values.slice(0, 4).every((value) => value === f.owner()) &&
      values.at(-1) === 101
    );
  });
  const last = candidates.at(-1);
  if (!last) throw new Error('No live first-page query for the current scope');
  return last;
}

async function deliverFirst(
  f: ReturnType<typeof watchHistory>,
  db: Awaited<ReturnType<typeof archive>>
) {
  await deliverEntry(firstPageEntry(f), db);
}

async function deliverAll(
  f: ReturnType<typeof watchHistory>,
  db: Awaited<ReturnType<typeof archive>>
) {
  for (let index = 0; index < f.entries.length; index++) {
    await deliverEntry(present(f.entries[index], 'loaded history page'), db);
  }
}

async function fixture(ids = Array.from({ length: 200 }, (_, i) => String(i))) {
  const db = await archive([
    ...ids.map((id, index) => row(id, -index)),
    row('500', null, { white_id: 'other' }),
    row('501', null, { time_control: 'another/5+0' }),
  ]);
  const watch = watchHistory();
  await deliverFirst(watch, db);
  return {
    ...watch,
    dispose: async () => {
      watch.dispose();
      await db.disconnect();
    },
    db,
    deliver: () => deliverFirst(watch, db),
    deliverAll: () => deliverAll(watch, db),
  };
}

function idsOf(rows: readonly { id: string }[]) {
  return rows.map((entry) => entry.id);
}

test('history binds every seat, clock pool and lookahead limit, filtering finished games before limiting', async () => {
  const f = await fixture();
  try {
    const query = present(f.entries[0], 'loaded history page').query();
    const owner = f.owner();
    expect(query.values).toEqual([owner, owner, owner, owner, 'test/%', 101]);
    expect(query.sql.replace(/\s+/g, ' ').trim()).toBe(
      "SELECT * FROM chess_multiplayer_games WHERE (white_id = ? OR black_id = ? OR red_id = ? OR blue_id = ?) AND deleted_at IS NULL AND outcome <> 'ongoing' AND (time_control IS NULL OR time_control LIKE ?) ORDER BY updated_at DESC, id ASC LIMIT ?"
    );
    f.setGame('original');
    flush();
    expect(present(f.entries[0], 'loaded history page').query().sql).toContain(
      'time_control IS NULL OR time_control NOT LIKE ?'
    );
    expect(present(f.entries[0], 'loaded history page').query().values).toEqual(
      [owner, owner, owner, owner, '%/%', 101]
    );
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
    flush();
    expect(f.entries).toHaveLength(2);
    const next = present(f.entries[1], 'loaded history page').query();
    expect(next.values.at(-1)).toBe(101);
    expect(next.values).toContain(-99);
    expect(next.values).toContain('99');
    expect(next.sql.replace(/\s+/g, ' ')).toContain(
      'ORDER BY updated_at DESC, id ASC'
    );
    present(f.entries[1], 'loaded history page').setLoading(true);
    flush();
    expect(history.rows().at(-1)?.id).toBe('99');
    expect(history.rows()).toHaveLength(100);
    expect(history.hasMore()).toBe(true);
    const before = f.entries.length;
    history.loadMore();
    flush();
    expect(f.entries).toHaveLength(before);
    await f.deliverAll();
    expect(history.rows()).toHaveLength(200);
    expect(new Set(idsOf(history.rows())).size).toBe(200);
    expect(history.hasMore()).toBe(false);
    history.loadMore();
    flush();
    expect(f.entries).toHaveLength(before);
  } finally {
    await f.dispose();
  }
});

test.each(['owner', 'game'])(
  'a new %s resets the pages and cannot inherit rows from a pending watch',
  async (scope) => {
    const f = await fixture();
    try {
      f.history.loadMore();
      flush();
      expect(f.entries).toHaveLength(2);
      for (const entry of f.entries) entry.setLoading(true);
      flush();
      if (scope === 'owner') f.setOwner('other');
      else f.setGame('another');
      flush();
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
    const ids = Array.from({ length: 101 }, (_, i) => String(400 - i));
    for (const entry of f.entries) entry.setLoading(true);
    f.setSaved(ids);
    flush();
    expect(f.history.rows()).toEqual([]);
    expect(f.history.hasMore()).toBe(false);
    const first = firstPageEntry(f);
    expect(first.query().values.at(-1)).toBe(101);
    expect(first.query().values.slice(5, -1)).toHaveLength(1);
    await deliverEntry(first, f.db);
    expect(f.history.rows()).toHaveLength(100);
    expect(f.history.rows()[0]?.id).toBe('300');
    expect(f.history.rows().at(-1)?.id).toBe('399');
    expect(f.history.hasMore()).toBe(true);
    const before = f.entries.length;
    f.history.loadMore();
    flush();
    expect(f.entries).toHaveLength(before + 1);
    const next = present(f.entries.at(-1), 'last history page').query();
    expect(next.values.at(-1)).toBe(101);
    expect(next.values).toContain(-399);
    expect(next.values).toContain('399');
    await deliverEntry(present(f.entries.at(-1), 'last history page'), f.db);
    expect(f.history.rows()).toHaveLength(101);
    expect(f.history.rows().at(-1)?.id).toBe('400');
    expect(historyHasNoDuplicates(f.history.rows())).toBe(true);
    expect(f.history.hasMore()).toBe(false);
    for (const entry of f.entries) entry.setLoading(true);
    f.setSaved(null);
    flush();
    expect(f.history.rows()).toEqual([]);
    expect(f.history.hasMore()).toBe(false);
    await f.deliver();
    expect(f.history.rows()[0]?.id).toBe('0');
    expect(f.history.hasMore()).toBe(true);
  } finally {
    await f.dispose();
  }
});

function historyHasNoDuplicates(rows: readonly { id: string }[]) {
  return new Set(idsOf(rows)).size === rows.length;
}

test('switching accounts or clearing the last bookmark cannot expose earlier saved results', async () => {
  const f = await fixture();
  try {
    const ids = ['19', '500', '501', "id' OR 1=1"];
    f.setSaved(ids);
    await f.deliver();
    expect(
      f.entries.some((entry) => entry.query().sql.includes("id' OR 1=1"))
    ).toBe(false);
    expect(f.history.rows().map((row) => row.id)).toEqual(['19']);
    for (const entry of f.entries) entry.setLoading(true);
    f.setOwner('other');
    flush();
    expect(f.history.rows()).toEqual([]);
    expect(f.history.hasMore()).toBe(false);
    await f.deliver();
    expect(f.history.rows().map((row) => row.id)).toEqual(['500']);
    for (const entry of f.entries) entry.setLoading(true);
    f.setSaved([]);
    flush();
    expect(f.history.rows()).toEqual([]);
    expect(f.history.hasMore()).toBe(false);
    await f.deliver();
    expect(f.history.rows()).toEqual([]);
    expect(f.history.hasMore()).toBe(false);
    const before = f.entries.length;
    f.history.loadMore();
    flush();
    expect(f.entries).toHaveLength(before);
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
    expect(
      present(f.entries.at(-1), 'last history page').query().values.slice(5, -1)
    ).toHaveLength(1);
  } finally {
    await f.dispose();
  }
});

test('keyset pages partition ties and nullable updated_at values exactly once', async () => {
  const specs: RowSpec[] = [
    ...Array.from({ length: 25 }, (_, i) =>
      row(`h${String(i).padStart(2, '0')}`, 20)
    ),
    ...Array.from({ length: 25 }, (_, i) =>
      row(`t${String(i).padStart(2, '0')}`, 10)
    ),
    ...Array.from({ length: 25 }, (_, i) =>
      row(`m${String(i).padStart(2, '0')}`, 5)
    ),
    ...Array.from({ length: 100 }, (_, i) =>
      row(`z${String(i).padStart(3, '0')}`, 0)
    ),
    ...Array.from({ length: 50 }, (_, i) =>
      row(`n${String(i).padStart(2, '0')}`, null)
    ),
  ];
  const db = await archive(specs.toReversed());
  const watch = watchHistory();
  try {
    const expected = specs.map((spec) => spec.id);
    await deliverFirst(watch, db);
    expect(idsOf(watch.history.rows())).toEqual(expected.slice(0, 100));
    expect(watch.history.hasMore()).toBe(true);
    watch.history.loadMore();
    flush();
    expect(watch.entries).toHaveLength(2);
    const second = present(watch.entries[1], 'loaded history page').query();
    expect(second.values.at(-1)).toBe(101);
    expect(second.values).toContain(0);
    expect(second.values).toContain('z024');
    await deliverEntry(present(watch.entries[1], 'loaded history page'), db);
    expect(idsOf(watch.history.rows())).toEqual(expected.slice(0, 200));
    expect(watch.history.hasMore()).toBe(true);
    watch.history.loadMore();
    flush();
    expect(watch.entries).toHaveLength(3);
    await deliverEntry(present(watch.entries[2], 'loaded history page'), db);
    expect(idsOf(watch.history.rows())).toEqual(expected);
    expect(historyHasNoDuplicates(watch.history.rows())).toBe(true);
    expect(watch.history.hasMore()).toBe(false);
    for (const entry of watch.entries) {
      expect(entry.query().values.at(-1)).toBe(101);
    }
  } finally {
    watch.dispose();
    await db.disconnect();
  }
});

test('a live reorder moves a row across the first page boundary without duplicates or holes', async () => {
  const f = await fixture();
  try {
    f.history.loadMore();
    flush();
    await f.deliverAll();
    expect(f.history.rows()).toHaveLength(200);
    await f.db.run(
      sql`UPDATE chess_multiplayer_games SET updated_at = 999 WHERE id = '150'`
    );
    const displayed = f.history.rows();
    await f.deliver();
    expect(f.history.isLoading()).toBe(true);
    expect(f.history.rows()).toBe(displayed);
    await deliverEntry(present(f.entries[1], 'updated cursor'), f.db);
    expect(f.history.rows()).toHaveLength(200);
    expect(historyHasNoDuplicates(f.history.rows())).toBe(true);
    expect(f.history.rows()[0]?.id).toBe('150');
    expect(idsOf(f.history.rows()).slice(1, 4)).toEqual(['0', '1', '2']);
  } finally {
    await f.dispose();
  }
});

test('a live deletion refills the downstream page boundary without duplicates or holes', async () => {
  const f = await fixture();
  try {
    f.history.loadMore();
    flush();
    await f.deliverAll();
    expect(f.history.rows()).toHaveLength(200);
    await f.db.run(
      sql`UPDATE chess_multiplayer_games SET deleted_at = 'gone' WHERE id = '10'`
    );
    await f.deliverAll();
    expect(f.history.rows()).toHaveLength(199);
    expect(historyHasNoDuplicates(f.history.rows())).toBe(true);
    expect(idsOf(f.history.rows())).not.toContain('10');
    expect(f.history.rows().at(-1)?.id).toBe('199');
    expect(f.history.hasMore()).toBe(false);
  } finally {
    await f.dispose();
  }
});

test('a first page live update reorders rows while loading keeps the previous page visible', async () => {
  const f = await fixture();
  try {
    present(f.entries[0], 'loaded history page').setLoading(true);
    flush();
    expect(f.history.rows()).toHaveLength(100);
    expect(f.history.rows()[0]?.id).toBe('0');
    await f.db.run(
      sql`UPDATE chess_multiplayer_games SET updated_at = 50 WHERE id = '5'`
    );
    await f.deliver();
    expect(f.history.rows()[0]?.id).toBe('5');
    expect(f.history.rows()).toHaveLength(100);
  } finally {
    await f.dispose();
  }
});

test('the next page cursor is by value, so deleting the boundary row before expanding still reaches the tail', async () => {
  const f = await fixture();
  try {
    await f.db.run(
      sql`UPDATE chess_multiplayer_games SET deleted_at = 'gone' WHERE id = '99'`
    );
    f.history.loadMore();
    flush();
    expect(f.entries).toHaveLength(2);
    const next = present(f.entries[1], 'loaded history page').query();
    expect(next.values.at(-1)).toBe(101);
    expect(next.values).toContain(-99);
    expect(next.values).toContain('99');
    await deliverEntry(present(f.entries[1], 'loaded history page'), f.db);
    expect(f.history.rows()).toHaveLength(200);
    expect(historyHasNoDuplicates(f.history.rows())).toBe(true);
    expect(f.history.rows().at(-1)?.id).toBe('199');
    expect(f.history.hasMore()).toBe(false);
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
