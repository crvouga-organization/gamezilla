import { expect, test } from 'bun:test';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { createFinishedMatches } from '@libs/game-session-client-ts/use-game-records';
import { createRoot, createSignal, flush } from 'solid-js';

function match(index: number): MultiplayerGame {
  return {
    id: String(index),
    white_id: 'alice',
    black_id: 'bob',
    fen: 'position',
    pgn: '',
    revision: 1,
    turn: '',
    outcome: 'draw',
    reason: null,
    time_control: 'test/5+0',
    white_ms: null,
    black_ms: null,
    clock_at_ms: null,
    paused_at_ms: null,
    draw_offer_by: null,
    rematch_offer_by: null,
    rematch_of: null,
    white_rating: null,
    black_rating: null,
    white_rating_diff: null,
    black_rating_diff: null,
    setup_ready: null,
  };
}

function fixture() {
  return createRoot((dispose) => {
    const [game, setGame] = createSignal('test');
    const [owner, setOwner] = createSignal("alice' OR 1=1");
    const [saved, setSaved] = createSignal<readonly string[] | null>(null);
    const [loading, setLoading] = createSignal(false);
    const [rows, setRows] = createSignal(
      Array.from({ length: 101 }, (_, i) => match(i))
    );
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
      setGame,
      setOwner,
      setSaved,
      setRows,
      setLoading,
      history,
      query,
      owner,
    };
  });
}

test('history binds every seat, clock pool and lookahead limit, filtering finished games before limiting', () => {
  const f = fixture();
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
    f.dispose();
  }
});

test('expanding a page keeps the first hundred visible, ignores duplicate requests and exhausts the last page', () => {
  const f = fixture();
  try {
    const { history } = f;
    expect(history.rows()).toHaveLength(100);
    expect(history.hasMore()).toBe(true);
    history.loadMore();
    f.setLoading(true);
    f.setRows([]);
    flush();
    expect(history.rows().at(-1)?.id).toBe('99');
    history.loadMore();
    expect(f.query().values.at(-1)).toBe(201);
    f.setRows(Array.from({ length: 200 }, (_, i) => match(i)));
    f.setLoading(false);
    flush();
    expect(history.rows()).toHaveLength(200);
    expect(history.hasMore()).toBe(false);
    history.loadMore();
    expect(f.query().values.at(-1)).toBe(201);
  } finally {
    f.dispose();
  }
});

test.each(['owner', 'game'])(
  'a new %s resets the limit and cannot inherit rows from a pending watch',
  (scope) => {
    const f = fixture();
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
      f.setRows([match(500)]);
      f.setLoading(false);
      flush();
      expect(f.history.rows().map((row) => row.id)).toEqual(['500']);
    } finally {
      f.dispose();
    }
  }
);

function deliverSavedPage(
  f: ReturnType<typeof fixture>,
  ids: readonly string[]
) {
  const { values, strings } = f.query();
  const bound = values.slice(5, -1);
  const entries = ids.map((id) =>
    id.replaceAll('%', '%25').replaceAll('|', '%7C')
  );
  expect(bound).toEqual(ids.length ? ['|' + entries.join('|') + '|'] : []);
  expect(strings.slice(values.length - 1).join(' ')).toMatch(
    /ORDER BY.*LIMIT/is
  );
  const limit = Number(values.at(-1));
  const archive = Array.from({ length: 401 }, (_, i) => match(i));
  f.setRows(archive.filter((row) => ids.includes(row.id)).slice(0, limit));
  f.setLoading(false);
  flush();
}

test('saved history finds older games outside the normal page and paginates its own results', () => {
  const f = fixture();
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
    deliverSavedPage(f, ids);
    expect(f.history.rows()).toHaveLength(100);
    expect(f.history.rows()[0]?.id).toBe('300');
    expect(f.history.rows().at(-1)?.id).toBe('399');
    expect(f.history.hasMore()).toBe(true);
    f.history.loadMore();
    f.setLoading(true);
    flush();
    expect(f.history.rows()).toHaveLength(100);
    expect(f.query().values.at(-1)).toBe(201);
    deliverSavedPage(f, ids);
    expect(f.history.rows()).toHaveLength(101);
    expect(f.history.rows().at(-1)?.id).toBe('400');
    expect(f.history.hasMore()).toBe(false);
    f.setLoading(true);
    f.setSaved(null);
    flush();
    expect(f.history.rows()).toEqual([]);
    expect(f.query().values.at(-1)).toBe(101);
    expect(f.query().values.slice(5, -1)).toEqual([]);
    f.setRows(Array.from({ length: 101 }, (_, i) => match(i)));
    f.setLoading(false);
    flush();
    expect(f.history.rows()[0]?.id).toBe('0');
    expect(f.history.hasMore()).toBe(true);
  } finally {
    f.dispose();
  }
});

test('switching accounts or clearing the last bookmark cannot expose earlier saved results', () => {
  const f = fixture();
  try {
    const normal = f.query().sql;
    const ids = ['399', "id' OR 1=1"];
    f.setSaved(ids);
    flush();
    deliverSavedPage(f, ids);
    expect(f.query().sql).not.toContain("id' OR 1=1");
    expect(f.history.rows().map((row) => row.id)).toEqual(['399']);
    f.setLoading(true);
    f.setOwner('other');
    flush();
    expect(f.history.rows()).toEqual([]);
    expect(f.history.hasMore()).toBe(false);
    expect(f.query().values.slice(0, 4)).toEqual(Array(4).fill('other'));
    f.setSaved([]);
    flush();
    expect(f.query().sql).not.toBe(normal);
    deliverSavedPage(f, []);
    expect(f.history.rows()).toEqual([]);
    expect(f.history.hasMore()).toBe(false);
    f.history.loadMore();
    expect(f.query().values.at(-1)).toBe(101);
  } finally {
    f.dispose();
  }
});

test('saved match IDs separate literal pipes from percent escapes and never match neighboring IDs', () => {
  const f = fixture();
  try {
    const archive = ['a', 'b', 'a|b', 'a%7Cb', 'a%257Cb', 'xa|b', 'a|by'];
    for (const [id, encoded] of [
      ['a|b', '|a%7Cb|'],
      ['a%7Cb', '|a%257Cb|'],
    ] as const) {
      f.setSaved([id]);
      flush();
      const bound = f.query().values.at(-2);
      expect(bound).toBe(encoded);
      if (typeof bound !== 'string') throw new Error('Missing saved IDs');
      const rows = archive.filter((key) =>
        bound.includes(
          '|' + key.replaceAll('%', '%25').replaceAll('|', '%7C') + '|'
        )
      );
      f.setRows(rows.map((key, i) => ({ ...match(i), id: key })));
      flush();
      expect(f.history.rows().map((row) => row.id)).toEqual([id]);
    }
  } finally {
    f.dispose();
  }
});
