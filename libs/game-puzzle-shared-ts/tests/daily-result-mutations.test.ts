import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { BILLING_TABLES } from '@libs/billing-shared-ts/tables';
import {
  bundledDocumentId,
  starterEditions,
} from '@libs/game-puzzle-shared-ts/bundled-content';
import { changePuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/change-attempt-mutation';
import {
  countsForDay,
  type DailyResultRow,
} from '@libs/game-puzzle-shared-ts/daily-results';
import { puzzleDailyResultsOwned } from '@libs/game-puzzle-shared-ts/daily-results-query';
import { PUZZLE_TABLES } from '@libs/game-puzzle-shared-ts/puzzle-tables';
import { ratePuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/rate-puzzle-attempt-mutation';
import { restartPuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/restart-attempt-mutation';
import { startPuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/start-attempt-mutation';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { MutationEnv } from '@pkgs/sync-engine-shared-ts/mutations-types';
import {
  FIRST_DAILY_DAY,
  UTC_DAY_MS,
} from '@pkgs/turn-game-shared-ts/daily-puzzles';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import type { PuzzleContent } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { createPuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';
import { PILE_GAME } from './pile-game';

const puzzle = (id: string) => ({
  id,
  title: id,
  description: '',
  difficulty: 'Easy',
  definition: '2',
  witness: ['step', 'step'],
});

const walk: PuzzleContent = {
  rulesVersion: 1,
  history: 'snapshots',
  daily: [{ firstNumber: 1, puzzleIds: ['one', 'two', 'three'] }],
  starterPacks: [
    {
      id: 'pack',
      title: 'Pack',
      description: '',
      puzzles: [puzzle('one'), puzzle('two'), puzzle('three'), puzzle('none')],
    },
  ],
  rules: {
    validateDefinition: () => ({ valid: true }),
    initial: () => ({ accepted: true, state: '0/0' }),
    validateState: () => ({ valid: true }),
    apply: (_definition, state, action) => {
      const [place = 0, moves = 0] = state.split('/').map(Number);
      return {
        accepted: true,
        state: `${action === 'back' ? place - 1 : place + 1}/${moves + 1}`,
      };
    },
    complete: (definition, state) => state.split('/')[0] === definition,
  },
  moveTarget: (definition, state) => ({
    moves: Number(state.split('/')[1]),
    optimalMoves: Number(definition),
  }),
};
const CATALOG = createPuzzleContentCatalog([
  { id: 'walk', puzzleContent: walk },
]);
const EDITIONS = starterEditions('walk', walk).revisions;
const revisionOf = (id: string) =>
  present(
    EDITIONS.find((row) => row.document_id === bundledDocumentId('walk', id)),
    id
  ).id;

const time = (day: number, clock: string) =>
  Date.parse(
    `${new Date(day * UTC_DAY_MS).toISOString().slice(0, 10)}T${clock}Z`
  );
const TURN_GAMES = createTurnGames([
  {
    rules: PILE_GAME.rules,
    capabilities: {
      puzzles: {
        ...PILE_GAME.puzzles,
        daily: [{ firstNumber: 1, puzzleIds: ['pile/win', 'pile/next'] }],
      },
    },
  },
]);

let db: SqlClient;
beforeEach(async () => {
  db = await openConformanceDb([...PUZZLE_TABLES, ...BILLING_TABLES]);
});
afterEach(() => db.disconnect());

function envAt(now: number, actorId = 'alice'): MutationEnv {
  return {
    actorId,
    accountId: actorId,
    deviceId: 'phone',
    isAnon: false,
    now: () => new Date(now),
    createId: () => 'unused',
    turnGames: TURN_GAMES,
  };
}

async function solve(args: {
  readonly attempt: string;
  readonly puzzle: string;
  readonly from: number;
  readonly steps: readonly { action: string; hint?: true }[];
  readonly everyMs?: number;
  readonly actor?: string;
}): Promise<number> {
  let now = args.from;
  await startPuzzleAttemptMutation(CATALOG).run(
    { tx: db, env: envAt(now, args.actor) },
    {
      attemptId: args.attempt,
      positionId: `${args.attempt}-0`,
      revisionId: revisionOf(args.puzzle),
      packRevisionId: revisionOf('pack'),
    }
  );
  return play({ ...args, from: now });
  async function play(p: typeof args) {
    for (const [index, step] of p.steps.entries()) {
      now += p.everyMs ?? 1000;
      await changePuzzleAttemptMutation(CATALOG).run(
        { tx: db, env: envAt(now, p.actor) },
        {
          attemptId: p.attempt,
          parentId: `${p.attempt}-${index}`,
          positionId: `${p.attempt}-${index + 1}`,
          command: { kind: 'play', ...step },
        }
      );
    }
    return now;
  }
}

const PERFECT = [{ action: 'step' }, { action: 'step' }];
const DETOUR = [
  { action: 'back' },
  { action: 'step' },
  { action: 'step' },
  { action: 'step' },
];

async function results(owner = 'alice'): Promise<readonly DailyResultRow[]> {
  const rows = await db.query(
    sql<DailyResultRow>`SELECT * FROM puzzle_content_daily_results WHERE owner_id = ${owner} ORDER BY day`
  );
  return rows;
}

describe('a pack puzzle on its day', () => {
  test('the first finished try is the score and later tries are practice', async () => {
    const start = time(FIRST_DAILY_DAY + 1, '10:00:00.000');
    await solve({ attempt: 'a', puzzle: 'two', from: start, steps: DETOUR });
    await solve({
      attempt: 'b',
      puzzle: 'two',
      from: start + 60_000,
      steps: PERFECT,
    });
    const [row] = await results();
    expect(await results()).toHaveLength(1);
    expect(row).toMatchObject({
      game_id: 'walk',
      day: FIRST_DAILY_DAY + 1,
      puzzle_id: 'two',
      outcome: 'solved',
      moves: 4,
      duration_ms: 4000,
      hints: 0,
      stars: 2,
    });
    expect(countsForDay(present(row, 'row'))).toBe(true);
  });

  test('two devices agree whichever sends its try first', async () => {
    const start = time(FIRST_DAILY_DAY + 1, '10:00:00.000');
    const tablet = {
      attempt: 'tablet',
      puzzle: 'two',
      from: start + 60_000,
      steps: PERFECT,
    };
    const phone = {
      attempt: 'phone',
      puzzle: 'two',
      from: start,
      steps: DETOUR,
    };
    await solve(tablet);
    await solve(phone);
    const [late] = await results();
    await db.run(sql`DELETE FROM puzzle_content_daily_results`);
    await solve({ ...phone, attempt: 'phone-2', actor: 'bob' });
    await solve({ ...tablet, attempt: 'tablet-2', actor: 'bob' });
    const [ordered] = await results('bob');
    const facts = (row: DailyResultRow | undefined) => ({
      moves: row?.moves,
      stars: row?.stars,
      finished: row?.finished_at,
      solved: row?.solved_at,
    });
    expect(facts(late)).toEqual(facts(ordered));
    expect(late?.moves).toBe(4);
  });

  test('an earlier day is kept but does not count, and a day to come is not kept', async () => {
    const start = time(FIRST_DAILY_DAY + 1, '10:00:00.000');
    await solve({ attempt: 'a', puzzle: 'one', from: start, steps: PERFECT });
    await solve({ attempt: 'b', puzzle: 'three', from: start, steps: PERFECT });
    await solve({ attempt: 'c', puzzle: 'none', from: start, steps: PERFECT });
    const rows = await results();
    expect(rows.map((row) => row.day)).toEqual([FIRST_DAILY_DAY]);
    expect(rows.map(countsForDay)).toEqual([false]);
  });

  test('a puzzle opened before midnight UTC counts when finished just after', async () => {
    await solve({
      attempt: 'a',
      puzzle: 'one',
      from: time(FIRST_DAILY_DAY, '23:59:30.000'),
      steps: PERFECT,
      everyMs: 60_000,
    });
    const [row] = await results();
    expect(row?.day).toBe(FIRST_DAILY_DAY);
    expect(countsForDay(present(row, 'row'))).toBe(true);
  });

  test('a playtest and an unfinished try leave no result', async () => {
    await solve({
      attempt: 'a',
      puzzle: 'one',
      from: time(FIRST_DAILY_DAY, '10:00:00.000'),
      steps: [{ action: 'step' }],
    });
    expect(await results()).toEqual([]);
  });

  test('everyone reads only their own results, newest day first', async () => {
    const start = time(FIRST_DAILY_DAY + 1, '10:00:00.000');
    await solve({ attempt: 'a', puzzle: 'one', from: start, steps: PERFECT });
    await solve({ attempt: 'b', puzzle: 'two', from: start, steps: PERFECT });
    await solve({
      attempt: 'c',
      puzzle: 'two',
      from: start,
      steps: PERFECT,
      actor: 'bob',
    });
    const read = await puzzleDailyResultsOwned.run(
      { db, env: envAt(start) },
      {}
    );
    expect(
      read['puzzle_content_daily_results']?.map((row) => [
        row['owner_id'],
        row['puzzle_id'],
      ])
    ).toEqual([
      ['alice', 'two'],
      ['alice', 'one'],
    ]);
  });
});

describe('time and personal bests of a pack puzzle', () => {
  const completion = async () =>
    (
      await db.query(
        sql<{
          attempt_id: string;
          best_moves: number;
          best_duration_ms: number;
        }>`SELECT attempt_id, best_moves, best_duration_ms FROM puzzle_content_completions`
      )
    )[0];

  test('fewest moves and best time are kept apart from the starred solve', async () => {
    const start = time(FIRST_DAILY_DAY, '10:00:00.000');
    await solve({
      attempt: 'slow',
      puzzle: 'none',
      from: start,
      steps: PERFECT,
      everyMs: 20_000,
    });
    expect(await completion()).toEqual({
      attempt_id: 'slow',
      best_moves: 2,
      best_duration_ms: 40_000,
    });
    await solve({
      attempt: 'quick',
      puzzle: 'none',
      from: start,
      steps: DETOUR,
    });
    expect(await completion()).toEqual({
      attempt_id: 'slow',
      best_moves: 2,
      best_duration_ms: 4000,
    });
  });

  test('a long pause is not time spent on the puzzle', async () => {
    await solve({
      attempt: 'pause',
      puzzle: 'none',
      from: time(FIRST_DAILY_DAY, '10:00:00.000'),
      steps: PERFECT,
      everyMs: 3_600_000,
    });
    expect((await completion())?.best_duration_ms).toBe(600_000);
  });

  test('an attempt begun before time was kept has moves and no time', async () => {
    const start = time(FIRST_DAILY_DAY, '10:00:00.000');
    await solve({ attempt: 'a', puzzle: 'none', from: start, steps: [] });
    await db.run(sql`UPDATE puzzle_content_attempts SET active_ms = ${null}`);
    for (const index of [0, 1])
      await changePuzzleAttemptMutation(CATALOG).run(
        { tx: db, env: envAt(start + 1000 * (index + 1)) },
        {
          attemptId: 'a',
          parentId: `a-${index}`,
          positionId: `a-${index + 1}`,
          command: { kind: 'play', action: 'step' },
        }
      );
    expect(await completion()).toMatchObject({
      best_moves: 2,
      best_duration_ms: null,
    });
  });

  test('starting again counts time from nothing', async () => {
    const start = time(FIRST_DAILY_DAY, '10:00:00.000');
    await solve({
      attempt: 'a',
      puzzle: 'none',
      from: start,
      steps: [{ action: 'step' }],
    });
    await restartPuzzleAttemptMutation(CATALOG).run(
      { tx: db, env: envAt(start + 9000) },
      { earlierAttemptId: 'a', attemptId: 'b', positionId: 'b-0' }
    );
    const [again] = await db.query(
      sql<{ active_ms: number }>`SELECT active_ms FROM puzzle_content_attempts WHERE id = ${'b'}`
    );
    expect(again?.active_ms).toBe(0);
  });
});

describe('a rated puzzle on its day', () => {
  const PUZZLE = 'pile/win';

  beforeEach(async () => {
    const seeded = new Date(0).toISOString();
    await db.run(sql`
      INSERT INTO chess_puzzles (id, fen, moves, rating, rating_deviation, popularity, nb_plays, themes, opening_tags, position_key, created_at, updated_at)
      VALUES (${PUZZLE}, ${'pile:3:black'}, ${'take1 take1'}, ${1500}, ${80}, ${0}, ${0}, ${'[]'}, ${'[]'}, ${PUZZLE}, ${seeded}, ${seeded})
    `);
    await db.run(sql`
      INSERT INTO permissions_quota_ledger (id, owner_id, quota, idempotency_key, amount, consumed_at, policy_version, created_at, updated_at, deleted_at)
      VALUES (${'charge'}, ${'alice'}, ${'puzzleRatedSolve'}, ${`puzzleRatedSolve:${PUZZLE}:a`}, ${1}, ${seeded}, ${'seeded'}, ${seeded}, ${seeded}, ${null})
    `);
  });

  let order = 0;
  async function happened(kind: string, at: number, uci: string | null = null) {
    order += 1;
    await db.run(sql`
      INSERT INTO chess_puzzle_interactions (id, owner_id, puzzle_id, puzzle_rating, kind, solve_idx, uci, "at", activity_order)
      VALUES (${`i${order}`}, ${'alice'}, ${PUZZLE}, ${1500}, ${kind}, ${1}, ${uci}, ${new Date(at).toISOString()}, ${order})
    `);
  }
  const finish = (
    attemptKey: string,
    outcome: 'solved' | 'failed' | 'abandoned',
    at: number
  ) =>
    ratePuzzleAttemptMutation.run(
      { tx: db, env: envAt(at) },
      {
        attemptKey,
        solveIdx: 2,
        ownerId: 'alice',
        puzzleId: PUZZLE,
        puzzleRating: 1500,
        puzzleRatingDeviation: 80,
        outcome,
        scorePermille: outcome === 'solved' ? 1000 : 0,
      }
    );

  test('a miss is the score and a solve on a later try still keeps the day', async () => {
    const start = time(FIRST_DAILY_DAY, '10:00:00.000');
    await happened('started', start);
    await finish('a', 'failed', start + 5000);
    expect((await results()).map(countsForDay)).toEqual([false]);
    await happened('started', start + 10_000);
    await happened('moved', start + 11_000, 'take1');
    await finish('b', 'solved', start + 12_000);
    const [row] = await results();
    expect(row).toMatchObject({
      outcome: 'missed',
      day: FIRST_DAILY_DAY,
      finished_at: new Date(start + 5000).toISOString(),
      solved_at: new Date(start + 12_000).toISOString(),
    });
    expect(countsForDay(present(row, 'row'))).toBe(true);
  });

  test('hints are kept and a skipped puzzle can still be played', async () => {
    const start = time(FIRST_DAILY_DAY, '10:00:00.000');
    await happened('started', start);
    await finish('skip', 'abandoned', start + 1000);
    expect(await results()).toEqual([]);
    await happened('started', start + 2000);
    await happened('used-hint', start + 3000);
    await happened('moved', start + 4000, 'take1');
    await finish('b', 'solved', start + 5000);
    expect((await results())[0]).toMatchObject({
      outcome: 'solved',
      hints: 1,
      started_at: new Date(start + 2000).toISOString(),
    });
  });

  test('a repeat solve that the recorded moves do not support is not kept', async () => {
    const start = time(FIRST_DAILY_DAY, '10:00:00.000');
    await happened('started', start);
    await finish('a', 'failed', start + 5000);
    await happened('started', start + 6000);
    await finish('b', 'solved', start + 7000);
    expect((await results())[0]?.solved_at).toBeNull();
  });
});
