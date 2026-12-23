import { expect, test } from 'bun:test';
import { choosePuzzleContinuationMutation } from '@product/game-puzzle-shared/choose-attempt-position-mutation';
import { CONTENT_TABLES } from '@product/game-puzzle-shared/content-tables';
import { restartPuzzleAttemptMutation } from '@product/game-puzzle-shared/restart-attempt-mutation';
import { startPuzzleAttemptMutation } from '@product/game-puzzle-shared/start-attempt-mutation';
import { openConformanceDb } from '@product/permissions-shared/world';
import { defineTable } from '@platform/db-schema-shared/define-table';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import { attachRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import { wrapMutationDbWithFallback } from '@platform/sync-engine-shared/write-capture';
import type { PuzzleContent } from '@platform/turn-game-shared/puzzle-content';
import { createPuzzleContentCatalog } from '@platform/turn-game-shared/puzzle-content-catalog';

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

const ENV = {
  actorId: 'alice',
  accountId: 'alice',
  deviceId: 'dev-1',
  isAnon: false,
  now: () => new Date('2026-12-09T00:00:01.000Z'),
  createId: () => 'id-1',
};

async function runAttemptWaves(
  db: SqlTx,
  run: (tx: SqlTx) => Promise<unknown>
): Promise<{ readonly waves: number; readonly queries: readonly string[] }> {
  let inFlight = 0;
  let waves = 0;
  const queries: string[] = [];
  const track = async <T>(text: string, work: () => Promise<T>): Promise<T> => {
    if (inFlight === 0) waves += 1;
    inFlight += 1;
    queries.push(text);
    await Promise.resolve();
    await Promise.resolve();
    try {
      return await work();
    } finally {
      inFlight -= 1;
    }
  };
  const tx = attachRequestReadScope<SqlTx>({
    query: (q) => track(q.sql, () => db.query(q)),
    run: (q) => track(q.sql, () => db.run(q)),
  });
  const wrapped = wrapMutationDbWithFallback(tx, ENV, () =>
    Promise.reject(new Error('unexpected AST fallback'))
  );
  await run(wrapped.tx);
  return { waves, queries };
}

async function expectReadAheadRun<Args>(
  db: SqlTx,
  mutation: {
    readonly readAhead?: (tx: SqlTx, args: Args) => void;
    readonly run: (
      ctx: { readonly tx: SqlTx; readonly env: typeof ENV },
      args: Args
    ) => Promise<unknown>;
  },
  args: Args,
  tableFragment: string
): Promise<void> {
  expect(mutation.readAhead).toBeDefined();
  const result = await runAttemptWaves(db, (tx) => {
    mutation.readAhead?.(tx, args);
    return mutation.run({ tx, env: ENV }, args);
  });
  expect(result.waves).toBeLessThanOrEqual(2);
  expect(result.queries.filter((q) => q.includes(tableFragment))).toHaveLength(
    1
  );
}

test('startPuzzleAttempt, restartPuzzleAttempt, and choosePuzzleContinuation expose readAhead and reuse cached reads without duplicating queries', async () => {
  const db = await openConformanceDb([...CONTENT_TABLES, billingSubscriptions]);
  try {
    await db.run(sql`INSERT INTO puzzle_content_documents
      (id, owner_id, game_id, kind, working_draft_id, published_revision_id, publication_count, status)
      VALUES (${'puz-1'}, ${'author'}, ${'counter'}, ${'puzzle'}, ${null}, ${'ed-1'}, ${1}, ${'published'})`);
    await db.run(sql`INSERT INTO puzzle_content_revisions
      (id, document_id, owner_id, game_id, kind, edition, title, description, difficulty, definition, rules_version)
      VALUES (${'ed-1'}, ${'puz-1'}, ${'author'}, ${'counter'}, ${'puzzle'}, ${1}, ${'Test'}, ${''}, ${'easy'}, ${'def'}, ${1})`);

    await expectReadAheadRun(
      db,
      startPuzzleAttemptMutation(CATALOG),
      {
        attemptId: 'att-ra-1',
        revisionId: 'ed-1',
        packRevisionId: null,
        positionId: 'pos-ra-0',
      },
      'FROM puzzle_content_revisions'
    );
    await expectReadAheadRun(
      db,
      restartPuzzleAttemptMutation(CATALOG),
      {
        attemptId: 'att-ra-2',
        earlierAttemptId: 'att-ra-1',
        positionId: 'pos-ra-1',
      },
      'FROM puzzle_content_attempts a'
    );
    await expectReadAheadRun(
      db,
      choosePuzzleContinuationMutation,
      {
        attemptId: 'att-ra-1',
        expectedPositionId: 'pos-ra-0',
        positionId: 'pos-ra-0',
        continuationId: 'pos-ra-cont-1',
      },
      'FROM puzzle_content_positions WHERE id IN'
    );
  } finally {
    await db.disconnect();
  }
});
