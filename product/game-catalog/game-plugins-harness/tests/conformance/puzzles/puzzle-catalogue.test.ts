import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { Sql } from '@platform/sql-shared/sql';
import type { QueryDef } from '@platform/sync-engine-shared/queries-types';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import type { PuzzleRecord } from '@platform/turn-game-shared/game-puzzle-feed';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import {
  puzzleFeedNearestQuery,
  puzzleFeedPoolQuery,
} from '@product/game-puzzle-shared/pool-query';
import {
  admitCataloguePuzzle,
  insertNewCatalogueRows,
} from '@product/game-puzzle-shared/puzzle-catalogue';
import { buildPuzzleCandidatesSql } from '@product/game-puzzle-shared/puzzle-feed-selection';
import { PUZZLE_TABLES } from '@product/game-puzzle-shared/puzzle-tables';
import { isTurnHarnessGame } from '@product/game-session-harness/harness-game';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@product/permissions-shared/world';
import { CONFORMANCE_GAMES } from '../../conformance-world';
import { forEveryTurnGame } from '../game-suite';
import { puzzleCase } from './puzzle-room';

const GAMES = createTurnGames(
  CONFORMANCE_GAMES.map((game) => game.shared.registration)
);

const ALL_KNOWN = CONFORMANCE_GAMES.filter(isTurnHarnessGame).flatMap((game) =>
  (game.fixtures.puzzles ?? []).map((fixture) => fixture.record)
);

function admitted(record: PuzzleRecord) {
  const admission = admitCataloguePuzzle(GAMES, {
    record,
    source: { url: null, tags: [] },
  });
  if (!admission.ok) throw new Error(admission.detail);
  return admission.row;
}

async function catalogue(): Promise<SqlClient> {
  const db = await openConformanceDb([...BILLING_TABLES, ...PUZZLE_TABLES]);
  expect(
    await insertNewCatalogueRows(
      db,
      ALL_KNOWN.map(admitted),
      '2026-01-01T00:00:00.000Z'
    )
  ).toBe(ALL_KNOWN.length);
  return db;
}

function isRowQuery(query: Sql<unknown>): query is Sql<QueryRow> {
  return query instanceof Sql;
}

function rowQueryOrThrow(query: Sql<unknown>): Sql<QueryRow> {
  if (isRowQuery(query)) return query;
  throw new Error('the catalogue query is not a SQL statement');
}

async function idsOf(
  db: SqlClient,
  query: QueryDef<unknown>,
  params: Readonly<Record<string, unknown>>
): Promise<string[]> {
  const parsed = await query.params?.['~standard'].validate(params);
  if (parsed === undefined || parsed.issues !== undefined)
    throw new Error(`invalid params: ${JSON.stringify(params)}`);
  const tables = await query.run(
    {
      db: {
        query: (q) => db.query(rowQueryOrThrow(q)),
      },
      env: mutationEnvFor('account without a subscription', CASE_NOW_MS),
    },
    parsed.value
  );
  return (tables['chess_puzzles'] ?? []).map((row) => String(row['id'])).sort();
}

forEveryTurnGame(import.meta.path, (game) => {
  const { known, puzzles } = puzzleCase(game);
  const own = known.map((fixture) => fixture.record.id).sort();
  const namespace = puzzles.namespace;

  test('its known puzzles enter the catalogue, and a copy under another id is kept out', async () => {
    const db = await catalogue();
    try {
      const copies = known.map((fixture) =>
        admitted({ ...fixture.record, id: `${fixture.record.id}x` })
      );
      expect(
        await insertNewCatalogueRows(db, copies, '2026-01-02T00:00:00.000Z')
      ).toBe(0);
    } finally {
      await db.disconnect();
    }
  });

  test('the pool and the nearest read offer its own puzzles alone', async () => {
    const db = await catalogue();
    try {
      expect(await idsOf(db, puzzleFeedPoolQuery, { namespace })).toEqual(own);
      const rating = known[0].record.rating;
      const nearest = await idsOf(db, puzzleFeedNearestQuery, {
        rating,
        namespace,
      });
      expect(nearest.length).toBeGreaterThan(0);
      for (const id of nearest) expect(own).toContain(id);
    } finally {
      await db.disconnect();
    }
  });

  test("the device's next pick offers its own puzzles alone", async () => {
    const db = await catalogue();
    try {
      const rows = await db.query(
        buildPuzzleCandidatesSql({
          namespace,
          rating: 1500,
          halfWindow: 1500,
          ownerId: 'someone',
          historyFilter: 'any',
          themes: [],
          currentPuzzleId: null,
        })
      );
      expect(rows.map((row) => String(row.id)).sort()).toEqual(own);
    } finally {
      await db.disconnect();
    }
  });
});
