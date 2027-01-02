import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import type { RatePuzzleAttemptArgs } from '@product/game-puzzle-shared/batch-puzzle-rating';
import { ratePuzzleAttemptMutation } from '@product/game-puzzle-shared/rate-puzzle-attempt-mutation';
import { ratedStartKeyPrefix } from '@product/game-puzzle-shared/rated-start-key';
import { PUZZLE_SCORE_PERMILLE } from '@product/game-puzzle-shared/rating';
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
  OWNER,
  openDb,
  SOLVED_P1,
  seedCatalogue,
} from './rating-attempt-fixture';

const PUZZLES: readonly Attempt[] = [
  SOLVED_P1,
  {
    attemptKey: 'a-2',
    puzzleId: 'p2',
    puzzleRating: 1580,
    outcome: 'abandoned',
    scorePermille: PUZZLE_SCORE_PERMILLE.loss,
    atMs: SOLVED_P1.atMs + 1_000,
  },
  {
    attemptKey: 'a-3',
    puzzleId: 'p3',
    puzzleRating: 1420,
    outcome: 'abandoned',
    scorePermille: PUZZLE_SCORE_PERMILLE.loss,
    atMs: SOLVED_P1.atMs + 2_000,
  },
];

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
  for (const puzzle of PUZZLES) {
    await seedCatalogue(db, puzzle.puzzleId, puzzle.puzzleRating);
  }
  const limitedEnv = mutationEnvFor('account without a subscription', atMs);
  return {
    db,
    limitedEnv,
    entry: (
      index: number,
      extra?: Pick<RatePuzzleAttemptArgs, 'startedAt' | 'chargeQuota'>
    ): RatePuzzleAttemptArgs => {
      const base = PUZZLES[index] ?? SOLVED_P1;
      return {
        attemptKey: base.attemptKey,
        solveIdx: 3,
        ownerId: limitedEnv.actorId,
        puzzleId: base.puzzleId,
        puzzleRating: base.puzzleRating,
        puzzleRatingDeviation: 80,
        outcome: 'abandoned',
        scorePermille: PUZZLE_SCORE_PERMILLE.loss,
        ...extra,
      };
    },
  };
}

async function seedPreCharge(
  db: Awaited<ReturnType<typeof openDb>>,
  actorId: string,
  puzzleId: string,
  atMs: number
) {
  const preKey = `${ratedStartKeyPrefix(puzzleId)}pre`;
  const iso = new Date(atMs).toISOString();
  await db.run(sql`
    INSERT INTO permissions_quota_ledger (
      id, owner_id, quota, idempotency_key, amount, consumed_at, policy_version
    ) VALUES (
      ${preKey}, ${actorId}, ${ACTION.puzzleRatedSolve}, ${preKey},
      ${1}, ${iso}, ${'test'}
    )
  `);
}

test('limited-quota single chargeQuota writes once, dedupes pre-charged starts, and denies excess', async () => {
  const { db, limitedEnv, entry } = await openLimitedQuotaDb();
  try {
    await ratePuzzleAttemptMutation.run(
      { tx: db, env: limitedEnv },
      entry(0, { chargeQuota: true })
    );
    await seedPreCharge(
      db,
      limitedEnv.actorId,
      entry(1).puzzleId,
      limitedEnv.now().getTime()
    );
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
    expect(OWNER).toBeTruthy();
  } finally {
    await db.disconnect();
  }
});

test('limited-quota batch with one pre-charged and one uncharged puzzle charges only the uncharged entry', async () => {
  const { db, limitedEnv, entry } = await openLimitedQuotaDb();
  try {
    await seedPreCharge(
      db,
      limitedEnv.actorId,
      entry(0).puzzleId,
      limitedEnv.now().getTime()
    );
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
