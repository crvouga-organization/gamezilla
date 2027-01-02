import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { attachRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import {
  joinPuzzleRatings,
  MAX_BATCHED_PUZZLE_RATINGS,
  type RatePuzzleAttemptArgs,
} from '@product/game-puzzle-shared/batch-puzzle-rating';
import { ratePuzzleAttemptMutation } from '@product/game-puzzle-shared/rate-puzzle-attempt-mutation';
import { ratedStartKeyPrefix } from '@product/game-puzzle-shared/rated-start-key';
import { PUZZLE_SCORE_PERMILLE } from '@product/game-puzzle-shared/rating';
import { QUOTA_NOT_CHARGED } from '@product/permissions-shared/mutation-permission';
import { DMN_INPUT } from '@product/permissions-shared/people';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import { buildPermissionPolicy } from '@product/permissions-shared/permission-policy';
import {
  mutationEnvFor,
  seedAccess,
  uniformTestLimit,
} from '@product/permissions-shared/world';
import {
  type Attempt,
  env,
  LINE,
  OWNER,
  openDb,
  rate,
  readEvents,
  readProfile,
  SEEDED_AT,
  SOLVED_P1,
  seedCatalogue,
  seedPlayerMoves,
} from './rating-attempt-fixture';

function toArgs(
  attempt: Attempt,
  extra?: Pick<
    RatePuzzleAttemptArgs,
    'startedAt' | 'chargeQuota' | 'followedLine'
  >
): RatePuzzleAttemptArgs {
  return {
    attemptKey: attempt.attemptKey,
    solveIdx: 3,
    ownerId: OWNER,
    puzzleId: attempt.puzzleId,
    puzzleRating: attempt.puzzleRating,
    puzzleRatingDeviation: 80,
    outcome: attempt.outcome,
    scorePermille: attempt.scorePermille,
    ...extra,
  };
}

function countingDb(db: SqlClient) {
  let statements = 0;
  const wrapped: SqlClient = {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (q) => db.prepare(q),
    transaction: (fn, mode) => db.transaction(fn, mode),
    query: (q) => {
      statements += 1;
      return db.query(q);
    },
    run: (q) => {
      statements += 1;
      return db.run(q);
    },
  };
  return {
    db: wrapped,
    count: () => statements,
    reset: () => {
      statements = 0;
    },
  };
}

const FIVE_PUZZLES: readonly Attempt[] = [
  SOLVED_P1,
  {
    attemptKey: 'a-2',
    puzzleId: 'p2',
    puzzleRating: 1580,
    outcome: 'failed',
    scorePermille: PUZZLE_SCORE_PERMILLE.loss,
    atMs: SOLVED_P1.atMs + 1_000,
  },
  {
    attemptKey: 'a-3',
    puzzleId: 'p3',
    puzzleRating: 1420,
    outcome: 'solved',
    scorePermille: PUZZLE_SCORE_PERMILLE.win,
    atMs: SOLVED_P1.atMs + 2_000,
  },
  {
    attemptKey: 'a-4',
    puzzleId: 'p4',
    puzzleRating: 1640,
    outcome: 'abandoned',
    scorePermille: PUZZLE_SCORE_PERMILLE.loss,
    atMs: SOLVED_P1.atMs + 3_000,
  },
  {
    attemptKey: 'a-5',
    puzzleId: 'p5',
    puzzleRating: 1510,
    outcome: 'solved',
    scorePermille: PUZZLE_SCORE_PERMILLE.half,
    atMs: SOLVED_P1.atMs + 4_000,
  },
];

async function seedFive(db: SqlClient, withMoves: boolean) {
  for (const puzzle of FIVE_PUZZLES) {
    await seedCatalogue(db, puzzle.puzzleId, puzzle.puzzleRating);
    if (withMoves && puzzle.outcome === 'solved') {
      await seedPlayerMoves(db, puzzle.puzzleId);
    }
  }
}

test('a 5-puzzle batch matches 5 sequential ratings and uses far fewer SQL statements', async () => {
  const singleDb = await openDb();
  const batchDb = await openDb();
  try {
    await seedFive(singleDb, true);
    await seedFive(batchDb, true);
    const singleMeter = countingDb(singleDb);
    const batchMeter = countingDb(batchDb);

    for (const attempt of FIVE_PUZZLES) {
      await ratePuzzleAttemptMutation.run(
        { tx: singleMeter.db, env: env(attempt.atMs) },
        toArgs(attempt)
      );
    }
    const singleCount = singleMeter.count();

    const earlier = FIVE_PUZZLES.slice(0, -1).map((attempt) => toArgs(attempt));
    const last = FIVE_PUZZLES[FIVE_PUZZLES.length - 1] ?? SOLVED_P1;
    await ratePuzzleAttemptMutation.run(
      { tx: batchMeter.db, env: env(last.atMs) },
      { ...toArgs(last), earlier }
    );
    const batchCount = batchMeter.count();

    expect(await readProfile(batchDb)).toEqual(await readProfile(singleDb));
    expect(await readEvents(batchDb)).toEqual(await readEvents(singleDb));
    const outcomes = async (db: SqlClient) =>
      db.query(sql<{
        readonly puzzle_id: string;
        readonly kind: string;
        readonly activity_order: number;
      }>`
        SELECT puzzle_id, kind, activity_order
        FROM chess_puzzle_interactions
        WHERE kind IN ('solved', 'failed', 'abandoned')
        ORDER BY puzzle_id ASC
      `);
    expect(await outcomes(batchDb)).toEqual(await outcomes(singleDb));
    expect(batchCount).toBeLessThan(singleCount);
    expect(batchCount).toBeLessThanOrEqual(16);
  } finally {
    await singleDb.disconnect();
    await batchDb.disconnect();
  }
});

test('joinPuzzleRatings folds consecutive ratings within namespace, cap, and size limits', () => {
  const first = toArgs(SOLVED_P1, { startedAt: SEEDED_AT, chargeQuota: true });
  const second = toArgs(FIVE_PUZZLES[1] ?? SOLVED_P1);
  const folded = joinPuzzleRatings(first, second, 5_000);
  const { ownerId: _ownerId, ...firstEarlier } = first;
  expect(folded?.earlier).toEqual([firstEarlier]);

  expect(
    joinPuzzleRatings(first, toArgs({ ...SOLVED_P1, puzzleId: 'other/p1' }), 0)
  ).toBeNull();
  expect(
    joinPuzzleRatings(
      { ...first, ownerId: 'alice' },
      { ...second, ownerId: 'bob' },
      0
    )
  ).toBeNull();
  expect(joinPuzzleRatings(first, folded ?? second, 0)).toBeNull();

  const full: RatePuzzleAttemptArgs = {
    ...second,
    earlier: Array.from({ length: MAX_BATCHED_PUZZLE_RATINGS - 1 }, (_, i) =>
      toArgs({
        ...SOLVED_P1,
        attemptKey: `k-${String(i)}`,
        puzzleId: `p-${String(i)}`,
      })
    ),
  };
  expect(joinPuzzleRatings(full, second, 0)).toBeNull();
  expect(
    joinPuzzleRatings({ ...first, followedLine: 'a'.repeat(16_000) }, second, 0)
  ).toBeNull();
});

test('batched rating rejects wrong scores, wrong actors, and unknown puzzles', async () => {
  const db = await openDb();
  try {
    await seedFive(db, false);
    const first = toArgs(SOLVED_P1, {
      startedAt: SEEDED_AT,
      chargeQuota: true,
      followedLine: LINE,
    });
    const wrongOutcome = toArgs({ ...SOLVED_P1, outcome: 'failed' });
    await expect(
      ratePuzzleAttemptMutation.run(
        { tx: db, env: env(SOLVED_P1.atMs) },
        { ...toArgs(FIVE_PUZZLES[1] ?? SOLVED_P1), earlier: [wrongOutcome] }
      )
    ).rejects.toMatchObject({ code: 'CHESS_RATING_SCORE_INVALID' });
    await expect(
      ratePuzzleAttemptMutation.run(
        { tx: db, env: { ...env(SOLVED_P1.atMs), actorId: 'stranger' } },
        { ...toArgs(FIVE_PUZZLES[1] ?? SOLVED_P1), earlier: [first] }
      )
    ).rejects.toMatchObject({ code: 'CHESS_WRITE_DENIED' });
    await expect(
      ratePuzzleAttemptMutation.run(
        { tx: db, env: env(SOLVED_P1.atMs) },
        {
          ...toArgs(FIVE_PUZZLES[1] ?? SOLVED_P1),
          earlier: [toArgs({ ...SOLVED_P1, puzzleId: 'missing' })],
        }
      )
    ).rejects.toMatchObject({ code: 'CHESS_PUZZLE_UNKNOWN' });
  } finally {
    await db.disconnect();
  }
});

test('batched rating ignores duplicate replays and rejects conflicting repeat outcomes', async () => {
  const db = await openDb();
  try {
    await seedFive(db, false);
    await seedPlayerMoves(db, 'p1');
    const first = toArgs(SOLVED_P1, {
      startedAt: SEEDED_AT,
      chargeQuota: true,
      followedLine: LINE,
    });
    await ratePuzzleAttemptMutation.run(
      { tx: db, env: env(SOLVED_P1.atMs) },
      { ...toArgs(FIVE_PUZZLES[1] ?? SOLVED_P1), earlier: [first] }
    );
    const afterFirst = await readProfile(db);
    expect(await readEvents(db)).toHaveLength(2);
    await ratePuzzleAttemptMutation.run(
      { tx: db, env: env(SOLVED_P1.atMs + 10_000) },
      { ...toArgs(FIVE_PUZZLES[1] ?? SOLVED_P1), earlier: [first] }
    );
    expect(await readProfile(db)).toEqual(afterFirst);
    const conflicting = toArgs({
      ...SOLVED_P1,
      outcome: 'failed',
      scorePermille: PUZZLE_SCORE_PERMILLE.loss,
    });
    await expect(
      ratePuzzleAttemptMutation.run(
        { tx: db, env: env(SOLVED_P1.atMs + 20_000) },
        { ...toArgs(FIVE_PUZZLES[1] ?? SOLVED_P1), earlier: [conflicting] }
      )
    ).rejects.toMatchObject({ code: 'CHESS_ATTEMPT_ALREADY_FINISHED' });
  } finally {
    await db.disconnect();
  }
});

test('batched rating updates existing profile and detects concurrent profile changes', async () => {
  const db = await openDb();
  try {
    await rate(db, SOLVED_P1);
    await seedFive(db, true);
    const p2 = FIVE_PUZZLES[1] ?? SOLVED_P1;
    const p3 = FIVE_PUZZLES[2] ?? SOLVED_P1;
    await ratePuzzleAttemptMutation.run(
      { tx: db, env: env(p3.atMs) },
      { ...toArgs(p3), earlier: [toArgs(p2)] }
    );
    expect(await readEvents(db)).toHaveLength(3);

    await seedCatalogue(db, 'p6', 1500);
    await seedCatalogue(db, 'p7', 1500);
    const racing: SqlClient = {
      ...db,
      query: async (q) => {
        if (q.sql.includes('UPDATE chess_puzzle_profiles')) return [];
        return db.query(q);
      },
    };
    await expect(
      ratePuzzleAttemptMutation.run(
        { tx: racing, env: env(p3.atMs + 5_000) },
        {
          ...toArgs({ ...p2, attemptKey: 'a-7', puzzleId: 'p7' }),
          earlier: [toArgs({ ...p2, attemptKey: 'a-6', puzzleId: 'p6' })],
        }
      )
    ).rejects.toThrow('Puzzle rating changed while this result was recorded.');
  } finally {
    await db.disconnect();
  }
});

test('batched readAhead uses batched IN lookups instead of single-entry prefetch and single chargeQuota handles an unrated solve', async () => {
  const db = await openDb();
  try {
    const asked: string[] = [];
    ratePuzzleAttemptMutation.readAhead?.(
      {
        query: async (q) => {
          asked.push(q.sql);
          return [];
        },
        run: async () => ({ changes: 0, lastInsertRowid: 0 }),
      },
      { ...toArgs(FIVE_PUZZLES[1] ?? SOLVED_P1), earlier: [toArgs(SOLVED_P1)] }
    );
    expect(asked).toHaveLength(5);
    expect(asked.every((q) => q.includes(' IN ('))).toBe(true);

    await seedCatalogue(db, 'p1', 1500);
    await seedPlayerMoves(db, 'p1');
    await ratePuzzleAttemptMutation.run(
      { tx: db, env: env(SOLVED_P1.atMs) },
      toArgs(SOLVED_P1, { startedAt: SEEDED_AT, chargeQuota: true })
    );
    expect(await readEvents(db)).toHaveLength(1);
    const ledger = await db.query(sql<{ readonly quota: string }>`
      SELECT quota FROM permissions_quota_ledger WHERE owner_id = ${OWNER}
    `);
    expect(ledger).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

async function openLimitedQuotaDb() {
  const db = await openDb();
  const atMs = SOLVED_P1.atMs;
  await seedAccess(db, {
    input: {
      [DMN_INPUT.who]: 'account without a subscription',
      [DMN_INPUT.payments]: 'yes',
    },
    nowMs: atMs,
    policy: buildPermissionPolicy({
      usageLimits: { ratedPuzzles: uniformTestLimit(2) },
    }),
  });
  await seedFive(db, false);
  const limitedEnv = mutationEnvFor('account without a subscription', atMs);
  return {
    db,
    limitedEnv,
    entry: (
      index: number,
      extra?: Pick<RatePuzzleAttemptArgs, 'startedAt' | 'chargeQuota'>
    ) => {
      const base = FIVE_PUZZLES[index] ?? SOLVED_P1;
      return {
        ...toArgs({
          ...base,
          outcome: 'abandoned',
          scorePermille: PUZZLE_SCORE_PERMILLE.loss,
        }),
        ownerId: limitedEnv.actorId,
        ...extra,
      };
    },
  };
}

test('limited-quota batch rejects uncharged attempts and accepts pre-charged ledger rows', async () => {
  const { db, limitedEnv, entry } = await openLimitedQuotaDb();
  try {
    await expect(
      ratePuzzleAttemptMutation.run(
        { tx: db, env: limitedEnv },
        { ...entry(1), earlier: [entry(0)] }
      )
    ).rejects.toMatchObject({ code: QUOTA_NOT_CHARGED });

    const iso = new Date(limitedEnv.now().getTime()).toISOString();
    for (const index of [0, 1]) {
      const key = `${ratedStartKeyPrefix(entry(index).puzzleId)}${String(index)}`;
      await db.run(sql`
        INSERT INTO permissions_quota_ledger (
          id, owner_id, quota, idempotency_key, amount, consumed_at, policy_version
        ) VALUES (
          ${key}, ${limitedEnv.actorId}, ${ACTION.puzzleRatedSolve}, ${key},
          ${1}, ${iso}, ${'test'}
        )
      `);
    }
    await ratePuzzleAttemptMutation.run(
      { tx: db, env: limitedEnv },
      { ...entry(1), earlier: [entry(0)] }
    );
    const ledger = await db.query(sql<{ readonly id: string }>`
      SELECT id FROM permissions_quota_ledger WHERE owner_id = ${limitedEnv.actorId}
    `);
    expect(ledger).toHaveLength(2);
  } finally {
    await db.disconnect();
  }
});

test('limited-quota batch bulk-inserts charges up to the daily limit and denies excess', async () => {
  const { db, limitedEnv, entry } = await openLimitedQuotaDb();
  try {
    await ratePuzzleAttemptMutation.run(
      { tx: db, env: limitedEnv },
      {
        ...entry(1, { chargeQuota: true }),
        earlier: [entry(0, { chargeQuota: true })],
      }
    );
    const ledger = await db.query(sql<{ readonly quota: string }>`
      SELECT quota FROM permissions_quota_ledger WHERE owner_id = ${limitedEnv.actorId}
    `);
    expect(ledger).toHaveLength(2);

    await expect(
      ratePuzzleAttemptMutation.run(
        { tx: db, env: limitedEnv },
        {
          ...entry(3, { chargeQuota: true }),
          earlier: [entry(2, { chargeQuota: true })],
        }
      )
    ).rejects.toThrow(`Quota ${ACTION.puzzleRatedSolve} denied.`);
    const second = await openLimitedQuotaDb();
    try {
      await ratePuzzleAttemptMutation.run(
        { tx: second.db, env: second.limitedEnv },
        {
          ...second.entry(0, { chargeQuota: true }),
          earlier: [
            { ...second.entry(0, { chargeQuota: true }), attemptKey: 'a-dup' },
          ],
        }
      );
      const dupLedger = await second.db.query(sql<{ readonly id: string }>`
        SELECT id FROM permissions_quota_ledger WHERE owner_id = ${second.limitedEnv.actorId}
      `);
      expect(dupLedger).toHaveLength(1);
    } finally {
      await second.db.disconnect();
    }
  } finally {
    await db.disconnect();
  }
});

test('limited-quota single chargeQuota writes once, dedupes pre-charged starts, and denies excess', async () => {
  const { db, limitedEnv, entry } = await openLimitedQuotaDb();
  try {
    await ratePuzzleAttemptMutation.run(
      { tx: db, env: limitedEnv },
      entry(0, { chargeQuota: true })
    );
    const iso = new Date(limitedEnv.now().getTime()).toISOString();
    const preKey = `${ratedStartKeyPrefix(entry(1).puzzleId)}pre`;
    await db.run(sql`
      INSERT INTO permissions_quota_ledger (
        id, owner_id, quota, idempotency_key, amount, consumed_at, policy_version
      ) VALUES (
        ${preKey}, ${limitedEnv.actorId}, ${ACTION.puzzleRatedSolve}, ${preKey},
        ${1}, ${iso}, ${'test'}
      )
    `);
    await ratePuzzleAttemptMutation.run(
      { tx: db, env: limitedEnv },
      entry(1, { chargeQuota: true })
    );
    const ledger = await db.query(sql<{ readonly id: string }>`
      SELECT id FROM permissions_quota_ledger WHERE owner_id = ${limitedEnv.actorId}
    `);
    expect(ledger).toHaveLength(2);
    await expect(
      ratePuzzleAttemptMutation.run(
        { tx: db, env: limitedEnv },
        entry(2, { chargeQuota: true })
      )
    ).rejects.toThrow(`Quota ${ACTION.puzzleRatedSolve} denied.`);
  } finally {
    await db.disconnect();
  }
});

test('limited-quota batch with one pre-charged and one uncharged puzzle charges only the uncharged entry', async () => {
  const { db, limitedEnv, entry } = await openLimitedQuotaDb();
  try {
    const iso = new Date(limitedEnv.now().getTime()).toISOString();
    const preKey = `${ratedStartKeyPrefix(entry(0).puzzleId)}pre`;
    await db.run(sql`
      INSERT INTO permissions_quota_ledger (
        id, owner_id, quota, idempotency_key, amount, consumed_at, policy_version
      ) VALUES (
        ${preKey}, ${limitedEnv.actorId}, ${ACTION.puzzleRatedSolve}, ${preKey},
        ${1}, ${iso}, ${'test'}
      )
    `);
    await ratePuzzleAttemptMutation.run(
      { tx: db, env: limitedEnv },
      {
        ...entry(1, { chargeQuota: true }),
        earlier: [entry(0, { chargeQuota: true })],
      }
    );
    const ledger = await db.query(sql<{ readonly id: string }>`
      SELECT id FROM permissions_quota_ledger WHERE owner_id = ${limitedEnv.actorId}
    `);
    expect(ledger).toHaveLength(2);
  } finally {
    await db.disconnect();
  }
});

test('batched rating skips missing-profile conflict when inserted concurrently and handles already-rated hints', async () => {
  const db = await openDb();
  try {
    await seedCatalogue(db, 'p1', 1500);
    await seedCatalogue(db, 'p2', 1500);
    await db.run(sql`
      INSERT INTO chess_puzzle_interactions (
        id, owner_id, puzzle_id, puzzle_rating, kind, solve_idx, uci, "at", activity_order, created_at, updated_at
      ) VALUES
      ('s1', ${OWNER}, 'p1', 1500, 'started', 0, NULL, ${SEEDED_AT}, 1, ${SEEDED_AT}, ${SEEDED_AT}),
      ('h1', ${OWNER}, 'p1', 1500, 'used_hint', 0, NULL, ${SEEDED_AT}, 2, ${SEEDED_AT}, ${SEEDED_AT}),
      ('m1', ${OWNER}, 'p1', 1500, 'moved', 1, 'e7e5', ${SEEDED_AT}, 3, ${SEEDED_AT}, ${SEEDED_AT}),
      ('m2', ${OWNER}, 'p1', 1500, 'moved', 1, NULL, ${SEEDED_AT}, 4, ${SEEDED_AT}, ${SEEDED_AT})
    `);
    const racingInsert: SqlClient = {
      ...db,
      run: async (q) => {
        if (q.sql.includes('INSERT INTO chess_puzzle_profiles')) {
          return { changes: 0, lastInsertRowid: 0 };
        }
        return db.run(q);
      },
    };
    await expect(
      ratePuzzleAttemptMutation.run(
        { tx: racingInsert, env: env(SOLVED_P1.atMs) },
        {
          ...toArgs(FIVE_PUZZLES[1] ?? SOLVED_P1),
          earlier: [toArgs(SOLVED_P1)],
        }
      )
    ).rejects.toThrow('Puzzle rating changed while this result was recorded.');
  } finally {
    await db.disconnect();
  }
});

test('batched readAhead reuses all five lookups and handles aborted transactions safely', async () => {
  const db = await openDb();
  try {
    await seedFive(db, true);
    const meter = countingDb(db);
    const scoped = attachRequestReadScope(meter.db);
    const earlier = FIVE_PUZZLES.slice(0, -1).map((attempt) => toArgs(attempt));
    const last = FIVE_PUZZLES[FIVE_PUZZLES.length - 1] ?? SOLVED_P1;
    const args: RatePuzzleAttemptArgs = { ...toArgs(last), earlier };
    const auth = {
      actorId: OWNER,
      accountId: OWNER,
      deviceId: 'dev-1',
      isAnon: false,
    };
    ratePuzzleAttemptMutation.readAhead?.(scoped, args, auth);
    await ratePuzzleAttemptMutation.run(
      { tx: scoped, env: env(last.atMs) },
      args
    );
    expect(meter.count()).toBe(12);

    let refused = 0;
    const reject = (): Promise<never> => {
      refused += 1;
      return Promise.reject(new Error('transaction aborted'));
    };
    const aborted = attachRequestReadScope<SqlClient>({
      ...db,
      query: reject,
      run: reject,
    });
    ratePuzzleAttemptMutation.readAhead?.(aborted, args, auth);
    await new Promise((done) => {
      setImmediate(done);
    });
    expect(refused).toBe(5);
  } finally {
    await db.disconnect();
  }
});
