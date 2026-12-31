import { expect } from 'bun:test';
import type { Clock, Timers } from '@platform/clock-shared/types';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import type {
  PostgresSqlClient,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { PUZZLE_TABLES } from '@product/game-puzzle-shared/puzzle-tables';
import { applyPuzzleAttemptRating } from '@product/game-puzzle-shared/rated-attempt';
import { DEFAULT_PUZZLE_RATING_STATE } from '@product/game-puzzle-shared/rating';
import { uniqueTables } from '@product/permissions-shared/world';
import {
  type Attempt,
  env,
  OWNER,
  readEvents,
  readProfile,
  SOLVED_P1,
  seedCatalogue,
  seedPlayerMoves,
  submitRating,
} from './rating-attempt-fixture';

type Timing = { clock: Clock; timers: Timers };

type Sessions = Timing & {
  first: PostgresSqlClient;
  second: PostgresSqlClient;
  blocker: number;
  contender: number;
};

async function sessionId(db: PostgresSqlClient) {
  const [session] = await db.query<{
    pid: number;
    socket: string;
    dir: string;
  }>(sql`
    SELECT r.pid, r.socket, r.dir FROM rating_session r
    JOIN pg_stat_activity a ON a.pid=r.pid
    WHERE a.datname='puzzle_rating'
      AND NOT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema='public' AND table_type='BASE TABLE'
      )
  `);
  if (!session || !/^\/tmp\/pg-drill-[A-Za-z0-9]+$/.test(session.socket))
    throw new Error('Expected an empty scratch database for puzzle ratings');
  expect(session.dir).toBe(session.socket + '/recovered');
  return session;
}

function solve(n: number): Attempt {
  return {
    ...SOLVED_P1,
    puzzleId: 'p' + n,
    puzzleRating: 1450 + 50 * n,
    attemptKey: 'first-p' + n,
    atMs: SOLVED_P1.atMs + n * 1000,
  };
}

async function submit(tx: SqlClient, attempt: Attempt) {
  const wrapped = wrapMutationDb(tx, env(attempt.atMs));
  await submitRating(wrapped.tx, attempt);
  return wrapped.getCapture().tables;
}

async function verifyBlocker(
  tx: SqlClient,
  sessions: Sessions,
  statement: string
) {
  const { blocker, contender, clock, timers } = sessions;
  const windowMs = 4000;
  const deadline = clock.now() + windowMs;
  for (let check = 0; check < windowMs; check++) {
    if (clock.now() >= deadline) break;
    const locks = await tx.query<{ pid: number }>(sql`
      SELECT held.pid FROM pg_locks held
      JOIN pg_locks waiting ON held.transactionid=waiting.transactionid
      WHERE held.granted=TRUE AND waiting.granted=FALSE
        AND waiting.pid=${contender} AND held.pid=${blocker}
    `);
    if (!locks.some((lock) => lock.pid === blocker)) {
      await new Promise<void>((resolve) => timers.setTimeout(resolve, 1));
      continue;
    }
    const [activity] = await tx.query<{ query: string }>(sql`
      SELECT query FROM pg_stat_activity WHERE pid=${contender} AND wait_event_type='Lock'
    `);
    expect(activity?.query).toContain(statement);
    return;
  }
  throw new Error('Did not observe rating contention at ' + statement);
}

async function expectIsolation(db: SqlClient, serializable: boolean) {
  const isolation = await db.query<{ isolation: string }>(sql`
    SELECT setting AS isolation FROM pg_settings WHERE name='transaction_isolation'
  `);
  expect(isolation).toEqual([
    { isolation: serializable ? 'serializable' : 'read committed' },
  ]);
}

async function race(
  sessions: Sessions,
  winner: Attempt,
  loser: Attempt,
  conflict: { statement: string; serializable: boolean }
) {
  const mode = conflict.serializable ? undefined : 'read-committed';
  const { first, second } = sessions;
  const { result } = await first.transaction(async (tx) => {
    await expectIsolation(tx, conflict.serializable);
    await submit(tx, winner);
    const result = second
      .transaction(async (other) => {
        await other.run(sql`SET LOCAL lock_timeout = '5s'`);
        await expectIsolation(other, conflict.serializable);
        return submit(other, loser);
      }, mode)
      .then(
        (tables) => ({ tables, error: null }),
        (error: unknown) => ({ tables: [], error })
      );
    await verifyBlocker(tx, sessions, conflict.statement);
    return { result };
  }, mode);
  return result;
}

async function verifyLedger(db: SqlClient, committed: readonly Attempt[]) {
  const interactions = await db.query<{
    id: string;
    puzzle_id: string;
    kind: string;
  }>(sql`
    SELECT id, puzzle_id, kind FROM chess_puzzle_interactions
    WHERE kind <> 'moved' ORDER BY activity_order, "at", id
  `);
  expect(interactions).toEqual(
    committed.map((attempt) => ({
      id: OWNER + '|' + attempt.attemptKey,
      puzzle_id: attempt.puzzleId,
      kind: attempt.outcome,
    }))
  );
  let player = DEFAULT_PUZZLE_RATING_STATE;
  const events = [];
  const rated = new Set<string>();
  for (const attempt of committed) {
    if (rated.has(attempt.puzzleId)) continue;
    rated.add(attempt.puzzleId);
    const before = player.rating;
    player = applyPuzzleAttemptRating({
      player,
      puzzleRating: attempt.puzzleRating,
      puzzleRatingDeviation: 80,
      scorePermille: attempt.scorePermille,
    });
    events.push({
      puzzle_id: attempt.puzzleId,
      outcome: attempt.outcome,
      rating_before: before,
      rating_after: player.rating,
    });
  }
  expect(await readEvents(db)).toEqual(events);
  expect(await readProfile(db)).toEqual([
    {
      rating: player.rating,
      rating_deviation: player.ratingDeviation,
      volatility_micros: player.volatilityMicros,
    },
  ]);
}

async function profileRace(
  sessions: Sessions,
  committed: Attempt[],
  n: number,
  isolation: 'read-committed' | 'serializable'
) {
  const winner = solve(n);
  const loser = solve(n + 1);
  const serializable = isolation === 'serializable';
  const statement =
    committed.length === 0
      ? 'INSERT INTO chess_puzzle_profiles'
      : 'UPDATE chess_puzzle_profiles';
  const { error } = await race(sessions, winner, loser, {
    statement,
    serializable,
  });
  if (serializable) expect(error).toMatchObject({ code: '40001' });
  else
    expect(error).toMatchObject({
      message: 'Puzzle rating changed while this result was recorded.',
    });
  committed.push(winner);
  await verifyLedger(sessions.second, committed);
  await sessions.second.transaction((tx) => submit(tx, loser));
  committed.push(loser);
  await verifyLedger(sessions.first, committed);
  const replay = await sessions.first.transaction((tx) => submit(tx, loser));
  expect(replay).not.toContain('chess_puzzle_profiles');
  await verifyLedger(sessions.second, committed);
}

async function replayRace(
  sessions: Sessions,
  committed: Attempt[],
  scenario: { puzzle: number; sameKey: boolean; serializable: boolean }
) {
  const { sameKey, serializable } = scenario;
  const winner = solve(scenario.puzzle);
  const loser: Attempt = {
    ...winner,
    attemptKey: sameKey ? winner.attemptKey : 'earlier-' + winner.puzzleId,
    atMs: sameKey ? winner.atMs + 1 : winner.atMs,
    outcome: 'abandoned',
    scorePermille: 0,
  };
  const result = await race(sessions, winner, loser, {
    serializable,
    statement: sameKey
      ? 'INSERT INTO chess_puzzle_interactions'
      : 'INSERT INTO chess_puzzle_rating_events',
  });
  committed.push(winner);
  const finished = { code: 'CHESS_ATTEMPT_ALREADY_FINISHED' };
  if (serializable) {
    expect(result.error).toMatchObject({ code: '40001' });
    await verifyLedger(sessions.second, committed);
    const retry = sessions.second.transaction((tx) => submit(tx, loser));
    if (sameKey) await expect(retry).rejects.toMatchObject(finished);
    else {
      const tables = await retry;
      expect(tables).not.toContain('chess_puzzle_profiles');
      expect(tables).not.toContain('chess_puzzle_rating_events');
      committed.push(loser);
    }
  } else if (sameKey) expect(result.error).toMatchObject(finished);
  else {
    expect(result.error).toBeNull();
    expect(result.tables).not.toContain('chess_puzzle_profiles');
    committed.push(loser);
  }
  await verifyLedger(sessions.first, committed);
}

export async function verifyRatingTransactions(
  first: PostgresSqlClient,
  second: PostgresSqlClient,
  timing: Timing
) {
  const owner = await sessionId(first);
  const rival = await sessionId(second);
  expect(rival.pid).not.toBe(owner.pid);
  expect(rival.socket).toBe(owner.socket);
  const tables = registerTables(
    uniqueTables([...BILLING_TABLES, ...PUZZLE_TABLES])
  );
  await reconcilePostgresSchema(first, tables, first.dbScope);
  for (let n = 1; n <= 10; n++) {
    const puzzle = solve(n);
    await seedCatalogue(first, puzzle.puzzleId, puzzle.puzzleRating);
    await seedPlayerMoves(first, puzzle.puzzleId);
  }
  const sessions = {
    first,
    second,
    blocker: owner.pid,
    contender: rival.pid,
    ...timing,
  };
  const committed: Attempt[] = [];
  await profileRace(sessions, committed, 1, 'read-committed');
  await replayRace(sessions, committed, {
    puzzle: 3,
    sameKey: false,
    serializable: false,
  });
  await replayRace(sessions, committed, {
    puzzle: 4,
    sameKey: true,
    serializable: false,
  });
  await profileRace(sessions, committed, 5, 'read-committed');
  await profileRace(sessions, committed, 7, 'serializable');
  await replayRace(sessions, committed, {
    puzzle: 9,
    sameKey: false,
    serializable: true,
  });
  await replayRace(sessions, committed, {
    puzzle: 10,
    sameKey: true,
    serializable: true,
  });
}
