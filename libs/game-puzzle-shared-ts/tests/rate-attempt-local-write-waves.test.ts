import { expect, test } from 'bun:test';
import { choosePuzzleContentDraftMutation } from '@libs/game-puzzle-shared-ts/choose-content-draft-mutation';
import { CONTENT_TABLES } from '@libs/game-puzzle-shared-ts/content-tables';
import { createPuzzleFromPackMutation } from '@libs/game-puzzle-shared-ts/create-pack-puzzle-mutation';
import { publishPuzzleContentMutation } from '@libs/game-puzzle-shared-ts/publish-content-mutation';
import { PUZZLE_TABLES } from '@libs/game-puzzle-shared-ts/puzzle-tables';
import { ratePuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/rate-puzzle-attempt-mutation';
import { PUZZLE_SCORE_PERMILLE } from '@libs/game-puzzle-shared-ts/rating';
import { withdrawPuzzleContentMutation } from '@libs/game-puzzle-shared-ts/withdraw-content-mutation';
import {
  createAppModeration,
  SHIPPED_TEAM_RULES,
} from '@libs/moderation-shared-ts/policy';
import { ACTION } from '@libs/permissions-shared-ts/permission-catalog';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import { attachRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { MutationEnv } from '@pkgs/sync-engine-shared-ts/mutations-types';
import {
  createPredictedWriteSlot,
  predictedWriteRows,
} from '@pkgs/sync-engine-shared-ts/predicted-write';
import { wrapMutationDbWithFallback } from '@pkgs/sync-engine-shared-ts/write-capture';
import type { PuzzleContent } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { createPuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';

const billingSubscriptions = defineTable({
  domain: 'billing',
  name: 'billing_subscriptions',
  columns: {
    account_id: 'text',
    status: 'text',
    current_period_end: 'timestamp',
    cancel_at_period_end: 'boolean',
    confirmed_at: 'timestamp',
  },
});

const counterPuzzle: PuzzleContent = {
  rulesVersion: 1,
  rules: {
    validateDefinition: () => ({ valid: true, issues: [] }),
    initial: () => ({ accepted: true, state: '0' }),
    apply: (_def, state, command) => ({
      accepted: true,
      state: `${state}:${command}`,
    }),
    validateState: () => ({ valid: true, issues: [] }),
    complete: (_def, state) => state === '0:win',
  },
};

const CATALOG = createPuzzleContentCatalog([
  { id: 'counter', puzzleContent: counterPuzzle },
]);

function isWriteSql(text: string): boolean {
  const trimmed = text.trimStart();
  if (/^(?:INSERT|UPDATE|DELETE|REPLACE)\b/i.test(trimmed)) return true;
  return (
    /^WITH\b/i.test(trimmed) &&
    /\b(?:INSERT|UPDATE|DELETE|REPLACE)\b/i.test(trimmed)
  );
}

function createCoalescedTestTx(db: SqlTx) {
  let inFlight = 0;
  let waves = 0;
  const pendingWrites: Array<() => Promise<void>> = [];
  const track = async <T>(exec: () => Promise<T>): Promise<T> => {
    if (inFlight === 0) waves += 1;
    inFlight += 1;
    await new Promise((resolve) => setImmediate(resolve));
    try {
      return await exec();
    } finally {
      inFlight -= 1;
    }
  };
  const flushWrites = async () => {
    const batch = pendingWrites.splice(0, pendingWrites.length);
    if (batch.length > 0) await Promise.all(batch.map((run) => run()));
  };
  const tx: SqlTx = {
    query: (q) => {
      if (!isWriteSql(q.sql)) {
        return flushWrites().then(() => track(() => db.query(q)));
      }
      const slot = createPredictedWriteSlot();
      pendingWrites.push(async () => {
        const rows = await track(() => db.query(q));
        slot.real = rows;
        for (const follow of slot.follows) follow(rows);
        slot.resolveReady(rows);
      });
      return Promise.resolve(predictedWriteRows(slot));
    },
    run: (q) => {
      if (!isWriteSql(q.sql)) {
        return flushWrites().then(() => track(() => db.run(q)));
      }
      pendingWrites.push(() => track(() => db.run(q)).then(() => undefined));
      return Promise.resolve({
        get changes(): number {
          throw new Error(`unexpected .changes read on: ${q.sql}`);
        },
        get lastInsertRowid(): number {
          throw new Error(`unexpected .lastInsertRowid read on: ${q.sql}`);
        },
      });
    },
  };
  return { tx, flushWrites, waves: () => waves };
}

async function runCoalesced(
  db: SqlTx,
  env: MutationEnv,
  work: (tx: SqlTx, env: MutationEnv) => Promise<void>
): Promise<number> {
  const coalesced = createCoalescedTestTx(db);
  const scoped = attachRequestReadScope(coalesced.tx);
  const coalescedEnv: MutationEnv = { ...env, coalescedLocalWrite: true };
  let astLoaded = false;
  const wrapped = wrapMutationDbWithFallback(scoped, coalescedEnv, () => {
    astLoaded = true;
    return Promise.reject(new Error('unexpected AST fallback'));
  });
  await work(wrapped.tx, coalescedEnv);
  await coalesced.flushWrites();
  expect(astLoaded).toBe(false);
  return coalesced.waves();
}

async function seedRatedPuzzle(
  db: SqlTx,
  ownerId: string,
  puzzleId: string
): Promise<void> {
  const at = '2026-12-20T00:00:00.000Z';
  await db.run(sql`
    INSERT INTO chess_puzzles (
      id, fen, moves, rating, rating_deviation, popularity, nb_plays,
      themes, opening_tags, position_key, created_at, updated_at
    ) VALUES (
      ${puzzleId}, ${'8/8/8/8/8/8/8/8 w - - 0 1'}, ${'e2e4 e7e5'},
      ${1500}, ${80}, ${0}, ${0}, ${'[]'}, ${'[]'},
      ${puzzleId}, ${at}, ${at}
    )
  `);
  await db.run(sql`
    INSERT INTO chess_puzzle_interactions (
      id, owner_id, puzzle_id, puzzle_rating, kind, solve_idx, uci,
      "at", activity_order, created_at, updated_at
    ) VALUES (
      ${`${ownerId}|${puzzleId}|moved|0`}, ${ownerId}, ${puzzleId},
      ${1500}, ${'moved'}, ${1}, ${'e7e5'}, ${at}, ${1}, ${at}, ${at}
    )
  `);
  await db.run(sql`
    INSERT INTO permissions_quota_ledger (
      id, owner_id, quota, idempotency_key, amount, consumed_at,
      policy_version, created_at, updated_at, deleted_at
    ) VALUES (
      ${`charge-${puzzleId}`}, ${ownerId}, ${ACTION.puzzleRatedSolve},
      ${`${ACTION.puzzleRatedSolve}:${puzzleId}:attempt-1`},
      ${1}, ${at}, ${'seeded'}, ${at}, ${at}, ${null}
    )
  `);
}

async function runRatedAttempt(
  db: SqlTx,
  env: MutationEnv,
  attempt: {
    readonly attemptKey: string;
    readonly puzzleId: string;
    readonly outcome: 'solved' | 'failed';
    readonly scorePermille: number;
  }
): Promise<number> {
  return runCoalesced(db, env, (tx, coalescedEnv) =>
    ratePuzzleAttemptMutation.run(
      { tx, env: coalescedEnv },
      {
        solveIdx: 2,
        ownerId: env.actorId,
        puzzleRating: 1500,
        puzzleRatingDeviation: 80,
        ...attempt,
      }
    )
  );
}

test('client-side ratePuzzleAttempt coalesces into at most 2 waves without LocalWriteReplay for initial, subsequent, and repeat attempts', async () => {
  const db = await openConformanceDb([...PUZZLE_TABLES, billingSubscriptions]);
  const ownerId = 'guest-1';
  const env: MutationEnv = {
    actorId: ownerId,
    accountId: null,
    deviceId: 'dev-1',
    isAnon: true,
    now: () => new Date('2026-12-20T00:01:00.000Z'),
    createId: () => 'id-1',
  };
  try {
    await seedRatedPuzzle(db, ownerId, 'p1');
    await seedRatedPuzzle(db, ownerId, 'p2');
    expect(
      await runRatedAttempt(db, env, {
        attemptKey: 'att-p1-1',
        puzzleId: 'p1',
        outcome: 'solved',
        scorePermille: PUZZLE_SCORE_PERMILLE.win,
      })
    ).toBeLessThanOrEqual(2);
    expect(
      await runRatedAttempt(db, env, {
        attemptKey: 'att-p2-1',
        puzzleId: 'p2',
        outcome: 'solved',
        scorePermille: PUZZLE_SCORE_PERMILLE.win,
      })
    ).toBeLessThanOrEqual(2);
    expect(
      await runRatedAttempt(db, env, {
        attemptKey: 'att-p1-2',
        puzzleId: 'p1',
        outcome: 'failed',
        scorePermille: PUZZLE_SCORE_PERMILLE.loss,
      })
    ).toBeLessThanOrEqual(2);

    const events = await db.query(
      sql<{ readonly puzzle_id: string }>`
        SELECT puzzle_id FROM chess_puzzle_rating_events ORDER BY puzzle_id
      `
    );
    expect(events).toEqual([{ puzzle_id: 'p1' }, { puzzle_id: 'p2' }]);
    const profiles = await db.query(
      sql<{ readonly rating: number }>`
        SELECT rating FROM chess_puzzle_profiles WHERE owner_id = ${ownerId}
      `
    );
    expect(profiles).toHaveLength(1);
    expect(profiles[0]?.rating).toBeGreaterThan(1500);
  } finally {
    await db.disconnect();
  }
});

async function seedAuthoringDrafts(db: SqlTx): Promise<void> {
  await db.run(sql`
    INSERT INTO puzzle_content_documents
      (id, owner_id, game_id, kind, working_draft_id, published_revision_id, publication_count, status)
    VALUES (${'doc-1'}, ${'alice'}, ${'counter'}, ${'puzzle'}, ${'draft-1'}, ${null}, ${0}, ${'draft'})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_drafts
      (id, document_id, owner_id, parent_id, title, description, difficulty, definition, conflicted,
        validation_status, validation_issues, validation_solution)
    VALUES (${'draft-1'}, ${'doc-1'}, ${'alice'}, ${null}, ${'Puzzle 1'}, ${''}, ${'easy'}, ${'def-1'}, ${false},
      ${'valid'}, ${'[]'}, ${'win'})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_drafts
      (id, document_id, owner_id, parent_id, title, description, difficulty, definition, conflicted,
        validation_status, validation_issues, validation_solution)
    VALUES (${'draft-alt'}, ${'doc-1'}, ${'alice'}, ${'draft-1'}, ${'Puzzle 1 alt'}, ${''}, ${'easy'}, ${'def-2'}, ${true},
      ${'valid'}, ${'[]'}, ${'win'})
  `);
}

test('client-side choosePuzzleContentDraft and publishPuzzleContent coalesce into at most 2 waves without LocalWriteReplay', async () => {
  const db = await openConformanceDb([...CONTENT_TABLES, billingSubscriptions]);
  const env: MutationEnv = {
    actorId: 'alice',
    accountId: 'alice',
    deviceId: 'dev-1',
    isAnon: false,
    now: () => new Date('2026-12-20T00:01:00.000Z'),
    createId: () => 'id-1',
    contentRules: createAppModeration(SHIPPED_TEAM_RULES),
  };
  try {
    await seedAuthoringDrafts(db);
    expect(
      await runCoalesced(db, env, (tx, coalescedEnv) =>
        choosePuzzleContentDraftMutation.run(
          { tx, env: coalescedEnv },
          {
            documentId: 'doc-1',
            chosenDraftId: 'draft-alt',
            expectedDraftId: 'draft-1',
            draftId: 'draft-2',
          }
        )
      )
    ).toBeLessThanOrEqual(2);
    expect(
      await runCoalesced(db, env, (tx, coalescedEnv) =>
        publishPuzzleContentMutation(CATALOG).run(
          { tx, env: coalescedEnv },
          { documentId: 'doc-1', draftId: 'draft-2' }
        )
      )
    ).toBeLessThanOrEqual(2);

    const [doc] = await db.query(
      sql<{
        readonly status: string;
        readonly published_revision_id: string | null;
      }>`
        SELECT status, published_revision_id FROM puzzle_content_documents WHERE id = ${'doc-1'}
      `
    );
    expect(doc).toEqual({
      status: 'published',
      published_revision_id: 'draft-2',
    });
  } finally {
    await db.disconnect();
  }
});

async function seedEmptyPack(db: SqlTx): Promise<void> {
  await db.run(sql`
    INSERT INTO puzzle_content_documents
      (id, owner_id, game_id, kind, working_draft_id, published_revision_id, publication_count, status)
    VALUES (${'pack-1'}, ${'alice'}, ${'counter'}, ${'pack'}, ${'pack-draft-1'}, ${null}, ${0}, ${'draft'})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_drafts
      (id, document_id, owner_id, parent_id, title, description, difficulty, definition, conflicted,
        validation_status, validation_issues, validation_solution)
    VALUES (${'pack-draft-1'}, ${'pack-1'}, ${'alice'}, ${null}, ${'Pack 1'}, ${''}, ${'easy'}, ${'{"items":[]}'}, ${false},
      ${'unchecked'}, ${'[]'}, ${null})
  `);
}

test('client-side withdrawPuzzleContent and createPuzzleFromPack coalesce into at most 2 waves without LocalWriteReplay', async () => {
  const db = await openConformanceDb([...CONTENT_TABLES, billingSubscriptions]);
  const env: MutationEnv = {
    actorId: 'alice',
    accountId: 'alice',
    deviceId: 'dev-1',
    isAnon: false,
    now: () => new Date('2026-12-20T00:01:00.000Z'),
    createId: () => 'id-1',
    contentRules: createAppModeration(SHIPPED_TEAM_RULES),
  };
  try {
    await seedAuthoringDrafts(db);
    await seedEmptyPack(db);
    expect(
      await runCoalesced(db, env, (tx, coalescedEnv) =>
        withdrawPuzzleContentMutation.run(
          { tx, env: coalescedEnv },
          { documentId: 'doc-1' }
        )
      )
    ).toBeLessThanOrEqual(2);
    expect(
      await runCoalesced(db, env, (tx, coalescedEnv) =>
        createPuzzleFromPackMutation(CATALOG).run(
          { tx, env: coalescedEnv },
          {
            packId: 'pack-1',
            parentId: 'pack-draft-1',
            packDraftId: 'pack-draft-2',
            puzzleId: 'pack-puzzle-1',
            puzzleDraftId: 'pack-puzzle-draft-1',
            body: {
              title: 'Added puzzle',
              description: '',
              difficulty: 'easy',
              definition: 'def-pack',
            },
          }
        )
      )
    ).toBeLessThanOrEqual(2);
  } finally {
    await db.disconnect();
  }
});

function authorEnv(): MutationEnv {
  return {
    actorId: 'alice',
    accountId: 'alice',
    deviceId: 'dev-1',
    isAnon: false,
    now: () => new Date('2026-12-20T00:01:00.000Z'),
    createId: () => 'id-1',
    contentRules: createAppModeration(SHIPPED_TEAM_RULES),
  };
}

test('createPuzzleFromPack rejects invalid or duplicate pack targets and retries existing puzzle identities', async () => {
  const db = await openConformanceDb([...CONTENT_TABLES, billingSubscriptions]);
  const env = authorEnv();
  const body = {
    title: 'Puzzle 1',
    description: '',
    difficulty: 'easy' as const,
    definition: 'def-1',
  };
  const mutation = createPuzzleFromPackMutation(CATALOG);
  try {
    await seedAuthoringDrafts(db);
    await seedEmptyPack(db);
    await expect(
      mutation.run(
        { tx: db, env },
        {
          packId: 'doc-1',
          parentId: 'draft-1',
          packDraftId: 'pack-draft-bad',
          puzzleId: 'pack-puzzle-2',
          puzzleDraftId: 'pack-puzzle-draft-2',
          body,
        }
      )
    ).rejects.toThrow('Open a readable pack draft before creating a puzzle.');
    await mutation.run(
      { tx: db, env },
      {
        packId: 'pack-1',
        parentId: 'pack-draft-1',
        packDraftId: 'pack-draft-2',
        puzzleId: 'doc-1',
        puzzleDraftId: 'draft-1',
        body,
      }
    );
    await expect(
      mutation.run(
        { tx: db, env },
        {
          packId: 'pack-1',
          parentId: 'pack-draft-2',
          packDraftId: 'pack-draft-3',
          puzzleId: 'doc-1',
          puzzleDraftId: 'draft-1',
          body,
        }
      )
    ).rejects.toThrow('That puzzle is already in the pack.');
  } finally {
    await db.disconnect();
  }
});
