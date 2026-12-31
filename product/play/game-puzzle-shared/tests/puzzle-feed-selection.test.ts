import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import {
  PUZZLE_MIN_PLAYS,
  PUZZLE_MIN_POPULARITY,
} from '@product/game-puzzle-shared/pool-ratings';
import {
  DEFAULT_PUZZLE_FEED_CONFIG,
  resolveEffectivePuzzleRating,
} from '@product/game-puzzle-shared/puzzle-feed-config';
import {
  capPuzzleCandidateOffset,
  pickNextPuzzle,
  pickPuzzleIdFromPool,
  selectPuzzleCandidates,
} from '@product/game-puzzle-shared/puzzle-feed-selection';
import {
  buildPuzzleCandidatesSql,
  buildPuzzleMatchedCountSql,
  buildPuzzlePoolArrivalReadSql,
  buildPuzzleTotalCountSql,
} from '@product/game-puzzle-shared/puzzle-feed-sql';
import {
  DEFAULT_PUZZLE_RATING_STATE,
  PUZZLE_RATING_LIMITS,
} from '@product/game-puzzle-shared/rating';
import { sqliteBindings } from './query-rows';

test('feed ratings use a bounded offset in automatic mode and ignore it in custom mode', () => {
  const config = { ...DEFAULT_PUZZLE_FEED_CONFIG, autoOffset: 500 };
  expect(resolveEffectivePuzzleRating({ config, profileRating: 1500 })).toBe(
    1900
  );
  expect(resolveEffectivePuzzleRating({ config, profileRating: 2999 })).toBe(
    PUZZLE_RATING_LIMITS.max
  );
  const customRating = (rating: number) =>
    resolveEffectivePuzzleRating({
      config: { ...config, mode: 'custom', customRating: rating },
      profileRating: 1500,
    });
  expect(customRating(1250.7)).toBe(1251);
  expect(customRating(-1)).toBe(PUZZLE_RATING_LIMITS.min);
  expect(customRating(Number.NaN)).toBe(DEFAULT_PUZZLE_RATING_STATE.rating);
});

describe('buildPuzzleCandidatesSql', () => {
  test('rating band bounds are present in SQL', () => {
    const query = buildPuzzleCandidatesSql({
      namespace: '',
      rating: 1500,
      halfWindow: 200,
      ownerId: '',
      historyFilter: 'any',
      themes: [],
      currentPuzzleId: null,
    });
    expect(query.sql).toContain('rating >= ?');
    expect(query.sql).toContain('rating <= ?');
    expect(query.values).toEqual([
      PUZZLE_MIN_POPULARITY,
      PUZZLE_MIN_PLAYS,
      1300,
      1700,
      50,
      0,
    ]);
  });

  test('neverSeen excludes interacted puzzles via subquery', () => {
    const query = buildPuzzleCandidatesSql({
      namespace: '',
      rating: 1500,
      halfWindow: 200,
      ownerId: 'user_123',
      historyFilter: 'neverSeen',
      themes: [],
      currentPuzzleId: null,
    });
    const normalized = query.sql.replace(/\s+/g, ' ');
    expect(normalized).toContain(
      'NOT IN ( SELECT puzzle_id FROM chess_puzzle_interactions'
    );
    expect(query.values).toContain('user_123');
  });
});

const failedPuzzleCatalog = `
  CREATE TABLE chess_puzzles (
    id TEXT PRIMARY KEY, rating INTEGER, popularity INTEGER,
    nb_plays INTEGER, themes TEXT, deleted_at TEXT
  );
  CREATE TABLE chess_puzzle_interactions (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, puzzle_id TEXT NOT NULL,
    kind TEXT NOT NULL, activity_order INTEGER NOT NULL, at TEXT NOT NULL
  );
  INSERT INTO chess_puzzles VALUES
    ('abandoned-only', 1500, 90, 300, '[]', NULL),
    ('failed-only', 1500, 90, 300, '[]', NULL),
    ('failed-then-solved', 1500, 90, 300, '[]', NULL),
    ('failed-then-solved-by-time', 1500, 90, 300, '[]', NULL),
    ('solved-then-failed', 1500, 90, 300, '[]', NULL),
    ('started-only', 1500, 90, 300, '[]', NULL);
  INSERT INTO chess_puzzle_interactions VALUES
    ('01', 'alice', 'failed-then-solved', 'solved', 2, '2026-01-01'),
    ('02', 'alice', 'failed-then-solved', 'failed', 1, '2026-01-02'),
    ('03', 'alice', 'failed-then-solved-by-time', 'solved', 0, '2026-01-02'),
    ('04', 'alice', 'failed-then-solved-by-time', 'failed', 0, '2026-01-01'),
    ('05', 'alice', 'solved-then-failed', 'solved', 0, '2026-01-01'),
    ('06', 'alice', 'solved-then-failed', 'failed', 0, '2026-01-01'),
    ('07', 'alice', 'abandoned-only', 'abandoned', 1, '2026-01-01'),
    ('08', 'alice', 'started-only', 'started', 1, '2026-01-01'),
    ('09', 'alice', 'failed-only', 'failed', 1, '2026-01-01'),
    ('10', 'alice', 'failed-then-solved-by-time', 'started', 0, '2025-12-31'),
    ('11', 'bob', 'failed-then-solved', 'solved', 0, '2026-01-01');
`;

test('pool counts and arrival reads exclude deleted puzzles and other namespaces', () => {
  using db = new Database(':memory:');
  db.run(failedPuzzleCatalog);
  db.run(
    `INSERT INTO chess_puzzles (id, deleted_at) VALUES ('pile/live', NULL), ('gone/deleted', '2026-01-01')`
  );
  const read = (query: ReturnType<typeof buildPuzzleTotalCountSql>) =>
    db
      .query<{ value: number }, (string | number | null)[]>(query.sql)
      .get(...sqliteBindings(query.values))?.value;
  expect(read(buildPuzzleTotalCountSql('pile/'))).toBe(1);
  expect(read(buildPuzzleTotalCountSql('gone/'))).toBe(0);
  expect(
    read(
      buildPuzzlePoolArrivalReadSql({ namespace: 'gone/', poolArrived: true })
    )
  ).toBeUndefined();
  expect(
    read(
      buildPuzzlePoolArrivalReadSql({ namespace: 'pile/', poolArrived: false })
    )
  ).toBe(0);
  expect(
    read(
      buildPuzzlePoolArrivalReadSql({ namespace: 'pile/', poolArrived: true })
    )
  ).toBe(1);
});

describe('buildPuzzleCandidatesSql history filters', () => {
  test('seen requires prior interaction', () => {
    const query = buildPuzzleCandidatesSql({
      namespace: '',
      rating: 1500,
      halfWindow: null,
      ownerId: 'user_123',
      historyFilter: 'seen',
      themes: [],
      currentPuzzleId: null,
    });
    const normalized = query.sql.replace(/\s+/g, ' ');
    expect(normalized).toContain(
      'id IN ( SELECT puzzle_id FROM chess_puzzle_interactions'
    );
    expect(normalized).not.toContain('NOT IN');
  });

  test('failed serves puzzles whose first outcome for the owner was failed', () => {
    using db = new Database(':memory:');
    db.run(failedPuzzleCatalog);
    const query = buildPuzzleCandidatesSql({
      namespace: '',
      rating: 1500,
      halfWindow: null,
      ownerId: 'alice',
      historyFilter: 'failed',
      themes: [],
      currentPuzzleId: null,
    });
    const rows = db
      .query<{ id: string }, (string | number | null)[]>(query.sql)
      .all(...sqliteBindings(query.values));
    expect(rows.map((row) => row.id)).toEqual([
      'failed-only',
      'failed-then-solved',
      'failed-then-solved-by-time',
    ]);
  });

  test('themes add a quoted-id OR filter over the synced array', () => {
    const query = buildPuzzleCandidatesSql({
      namespace: '',
      rating: 1500,
      halfWindow: null,
      ownerId: '',
      historyFilter: 'any',
      themes: ['fork', 'mate'],
      currentPuzzleId: null,
    });
    const normalized = query.sql.replace(/\s+/g, ' ');
    expect(normalized).toContain('instr(themes, ?) > 0 OR instr(themes, ?)');
    expect(query.values).toEqual(
      expect.arrayContaining(['"fork"', '"mate"', 50])
    );
  });
});

describe('buildPuzzleCandidatesSql filters and offsets', () => {
  test('currentPuzzleId adds inequality filter', () => {
    const query = buildPuzzleCandidatesSql({
      namespace: '',
      rating: 1500,
      halfWindow: 200,
      ownerId: 'user_123',
      historyFilter: 'neverSeen',
      themes: [],
      currentPuzzleId: 'puzzle_99',
    });
    expect(query.sql).toContain('id != ?');
    expect(query.values).toContain('puzzle_99');
  });

  test('halfWindow null omits rating bounds (unbounded fallback)', () => {
    const query = buildPuzzleCandidatesSql({
      namespace: '',
      rating: 3000,
      halfWindow: null,
      ownerId: '',
      historyFilter: 'any',
      themes: [],
      currentPuzzleId: null,
      pickOffset: 28,
    });
    expect(query.sql).not.toContain('rating >=');
    expect(query.sql).not.toContain('rating <=');
    expect(query.sql).toContain('ORDER BY ABS(rating - ?)');
    expect(query.values).toEqual([
      PUZZLE_MIN_POPULARITY,
      PUZZLE_MIN_PLAYS,
      3000,
      50,
    ]);
  });
});

describe('capPuzzleCandidateOffset', () => {
  test('invalid catalog sizes or offsets cannot reach SQL pagination', () => {
    for (const invalid of [Number.NaN, Infinity, -1, 4.5]) {
      expect(capPuzzleCandidateOffset(invalid, 500)).toBe(0);
      expect(capPuzzleCandidateOffset(100, invalid)).toBe(0);
      const query = buildPuzzleCandidatesSql({
        namespace: '',
        rating: 1500,
        halfWindow: 200,
        ownerId: '',
        historyFilter: 'any',
        themes: [],
        currentPuzzleId: null,
        pickOffset: invalid,
      });
      expect(query.values.at(-1)).toBe(0);
    }
  });

  test('large catalogs still respect the candidate offset ceiling', () => {
    expect(capPuzzleCandidateOffset(800, 5000)).toBe(150);
    expect(capPuzzleCandidateOffset(800, 70)).toBe(20);
  });

  test('clamps past end of small catalog', () => {
    expect(capPuzzleCandidateOffset(71, 50)).toBe(0);
    expect(capPuzzleCandidateOffset(10, 50)).toBe(0);
  });

  test('preserves offset when catalog is large enough', () => {
    expect(capPuzzleCandidateOffset(71, 5000)).toBe(71);
    expect(capPuzzleCandidateOffset(0, 5000)).toBe(0);
  });
});

describe('buildPuzzleMatchedCountSql', () => {
  test('counts with theme filter and no limit', () => {
    const query = buildPuzzleMatchedCountSql({
      namespace: '',
      rating: 1200,
      halfWindow: 400,
      ownerId: 'u1',
      historyFilter: 'neverSeen',
      themes: ['fork'],
      currentPuzzleId: null,
    });
    expect(query.sql).toContain('COUNT(*)');
    expect(query.sql).not.toContain('LIMIT');
    expect(query.values).toContain('"fork"');
  });
});

describe('pickPuzzleIdFromPool', () => {
  test('returns null on empty pool', () => {
    expect(
      pickPuzzleIdFromPool({
        rows: [],
        rating: 1500,
        preferredBand: 100,
        seed: 'anything',
      })
    ).toBe(null);
  });

  test('seeded selection is stable across runs', () => {
    const rows = [
      { id: 'p1', rating: 1500 },
      { id: 'p2', rating: 1500 },
      { id: 'p3', rating: 1500 },
      { id: 'p4', rating: 1500 },
    ];
    const a = pickPuzzleIdFromPool({
      rows,
      rating: 1500,
      preferredBand: 100,
      seed: 'sess-1',
    });
    const b = pickPuzzleIdFromPool({
      rows,
      rating: 1500,
      preferredBand: 100,
      seed: 'sess-1',
    });
    expect(a).toBe(b);
    expect(a).not.toBe(null);
  });

  const ratings = Array.from({ length: 30 }, (_, n) => 1300 + n * 20);
  const picked = (rows: readonly number[], preferredBand: number) =>
    new Set(
      Array.from({ length: 300 }, (_, turn) =>
        Number(
          pickPuzzleIdFromPool({
            rows: rows.map((rating) => ({ id: String(rating), rating })),
            rating: 1500,
            preferredBand,
            seed: `turn-${String(turn)}`,
          })
        )
      )
    );

  test('a few close puzzles do not crowd out the other matches', () => {
    expect([...picked(ratings, 20)].sort()).toEqual(
      ratings.filter((rating) => Math.abs(rating - 1490) <= 90)
    );
  });

  test('plenty of close puzzles keep the pick inside the preferred band', () => {
    expect([...picked(ratings, 100)].sort()).toEqual(
      ratings.filter((rating) => Math.abs(rating - 1500) <= 100)
    );
  });
});

test('widening for a feed that serves played puzzles varies the pick', () => {
  const rows = [900, 950, 1000].map((rating) => ({
    id: String(rating),
    rating,
  }));
  const pick = (servesPlayed: boolean, turn: number) =>
    pickNextPuzzle({
      banded: { rows: [], isLoading: false },
      fallback: { rows, isLoading: false },
      exhausted: [],
      rating: 1500,
      seed: `turn-${String(turn)}`,
      servesPlayed,
    });
  const turns = Array.from({ length: 9 }, (_, turn) => turn);
  expect(new Set(turns.map((turn) => pick(true, turn).puzzleId)).size).toBe(3);
  expect(new Set(turns.map((turn) => pick(false, turn).puzzleId)).size).toBe(1);
  expect(pick(true, 0).source).toBe('widened');
});

describe('selectPuzzleCandidates', () => {
  const banded = { rows: [{ id: 'b', rating: 1500 }], isLoading: false };
  const fallback = { rows: [{ id: 'f', rating: 1900 }], isLoading: false };

  test('prefers the banded page while it has rows', () => {
    expect(selectPuzzleCandidates(banded, fallback)).toBe(banded);
  });

  test('falls back to the unbounded page when the band is empty', () => {
    expect(
      selectPuzzleCandidates({ rows: [], isLoading: false }, fallback)
    ).toBe(fallback);
  });
});

test('opening tags intersect motifs in both the feed and the matching count', () => {
  using db = new Database(':memory:');
  db.run(failedPuzzleCatalog);
  db.run(`ALTER TABLE chess_puzzles ADD COLUMN opening_tags TEXT DEFAULT '[]';
    UPDATE chess_puzzles SET themes='["fork"]' WHERE id IN ('failed-only','started-only');
    UPDATE chess_puzzles SET opening_tags='["Sicilian_Defense"]' WHERE id IN ('failed-only','abandoned-only');
    UPDATE chess_puzzles SET opening_tags='["Sicilian_Defense_Dragon"]' WHERE id='started-only';`);
  const input = {
    namespace: '',
    rating: 1500,
    halfWindow: 300,
    ownerId: '',
    historyFilter: 'any' as const,
    themes: ['tag:Sicilian_Defense', 'tag:French_Defense', 'fork', 'pin'],
    currentPuzzleId: null,
  };
  const query = buildPuzzleCandidatesSql(input);
  expect(
    db
      .query<{ id: string }, (string | number | null)[]>(query.sql)
      .all(...sqliteBindings(query.values))
      .map((r) => r.id)
  ).toEqual(['failed-only']);
  const count = buildPuzzleMatchedCountSql(input);
  expect(db.query(count.sql).get(...sqliteBindings(count.values))).toEqual({
    value: 1,
  });
  const tags = buildPuzzleMatchedCountSql({
    ...input,
    themes: ['tag:Sicilian_Defense'],
    halfWindow: null,
  });
  expect(db.query(tags.sql).get(...sqliteBindings(tags.values))).toEqual({
    value: 2,
  });
});
