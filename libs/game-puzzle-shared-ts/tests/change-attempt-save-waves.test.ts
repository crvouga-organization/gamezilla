import { expect, test } from 'bun:test';
import { appendPuzzleInteractionMutation } from '@libs/game-puzzle-shared-ts/append-puzzle-interaction-mutation';
import { changePuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/change-attempt-mutation';
import { choosePuzzleContinuationMutation } from '@libs/game-puzzle-shared-ts/choose-attempt-position-mutation';
import { CONTENT_TABLES } from '@libs/game-puzzle-shared-ts/content-tables';
import { createPuzzleContentMutation } from '@libs/game-puzzle-shared-ts/create-content-mutation';
import { editPuzzlePackMutation } from '@libs/game-puzzle-shared-ts/edit-pack-mutation';
import { publishPuzzleContentMutation } from '@libs/game-puzzle-shared-ts/publish-content-mutation';
import { PUZZLE_TABLES } from '@libs/game-puzzle-shared-ts/puzzle-tables';
import { restartPuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/restart-attempt-mutation';
import { savePuzzleContentDraftMutation } from '@libs/game-puzzle-shared-ts/save-content-draft-mutation';
import { startPuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/start-attempt-mutation';
import { startPuzzlePlaytestMutation } from '@libs/game-puzzle-shared-ts/start-playtest-mutation';
import { validatePuzzleContentDraftMutation } from '@libs/game-puzzle-shared-ts/validate-content-mutation';
import {
  createAppModeration,
  SHIPPED_TEAM_RULES,
} from '@libs/moderation-shared-ts/policy';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import { attachRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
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

async function yieldMicrotasks(steps: number): Promise<void> {
  for (let i = 0; i < steps; i += 1) {
    await Promise.resolve();
  }
}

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

function waveTrackingTx(db: SqlTx) {
  let inFlight = 0;
  let waves = 0;
  const track = async <T>(work: () => Promise<T>): Promise<T> => {
    if (inFlight === 0) waves += 1;
    inFlight += 1;
    await yieldMicrotasks(2);
    try {
      return await work();
    } finally {
      inFlight -= 1;
    }
  };
  const tx: SqlTx = {
    query: (q) => track(() => db.query(q)),
    run: (q) => track(() => db.run(q)),
  };
  return { tx, waveCount: () => waves };
}

async function seedAttemptFixture(db: SqlTx) {
  await db.run(sql`INSERT INTO puzzle_content_revisions
    (id, document_id, owner_id, game_id, kind, edition, title, description, difficulty, definition, rules_version)
    VALUES (${'ed-1'}, ${'puz-1'}, ${'author'}, ${'counter'}, ${'puzzle'}, ${1}, ${'Test'}, ${''}, ${'easy'}, ${'def'}, ${1})`);
  await db.run(sql`INSERT INTO puzzle_content_attempts
    (id, owner_id, puzzle_id, game_id, mode, source_id, rules_version, current_position_id, activity_order)
    VALUES (${'att-1'}, ${'alice'}, ${'puz-1'}, ${'counter'}, ${'ordinary'}, ${'ed-1'}, ${1}, ${'pos-0'}, ${1})`);
  await db.run(sql`INSERT INTO puzzle_content_positions
    (id, owner_id, attempt_id, parent_id, history, conflicted)
    VALUES (${'pos-0'}, ${'alice'}, ${'att-1'}, ${null}, ${JSON.stringify({ entries: [{ action: null, state: '0' }], cursor: 0 })}, ${false})`);
}

const ATTEMPT_ENV = {
  actorId: 'alice',
  accountId: 'alice',
  deviceId: 'dev-1',
  isAnon: false,
  now: () => new Date('2026-12-09T00:00:01.000Z'),
  createId: () => 'id-1',
};

test('changePuzzleAttempt pipelines reads and writes into at most 2 waves without AST fallback', async () => {
  const db = await openConformanceDb([...CONTENT_TABLES, billingSubscriptions]);
  try {
    await seedAttemptFixture(db);
    const tracked = waveTrackingTx(db);
    let astLoaded = false;
    const wrapped = wrapMutationDbWithFallback(tracked.tx, ATTEMPT_ENV, () => {
      astLoaded = true;
      return Promise.reject(new Error('unexpected AST fallback'));
    });

    const mutation = changePuzzleAttemptMutation(CATALOG);
    expect(mutation.sealsAtWrite).toBe(true);
    expect(mutation.readAhead).toBeDefined();
    await mutation.run(
      { tx: wrapped.tx, env: ATTEMPT_ENV },
      {
        attemptId: 'att-1',
        parentId: 'pos-0',
        positionId: 'pos-1',
        command: { kind: 'play', action: 'win' },
      }
    );

    expect(tracked.waveCount()).toBeLessThanOrEqual(2);
    expect(astLoaded).toBe(false);
    const [attempt] = await db.query(
      sql<{
        current_position_id: string;
        activity_order: number;
      }>`SELECT current_position_id, activity_order FROM puzzle_content_attempts WHERE id = ${'att-1'}`
    );
    expect(attempt).toEqual({
      current_position_id: 'pos-1',
      activity_order: 2,
    });
  } finally {
    await db.disconnect();
  }
});

test('changePuzzleAttempt readAhead satisfies run reads from the request cache and seals at write', async () => {
  const db = await openConformanceDb([...CONTENT_TABLES, billingSubscriptions]);
  try {
    await seedAttemptFixture(db);
    const tracked = waveTrackingTx(db);
    const scoped = attachRequestReadScope(tracked.tx);
    let astLoaded = false;
    const wrapped = wrapMutationDbWithFallback(scoped, ATTEMPT_ENV, () => {
      astLoaded = true;
      return Promise.reject(new Error('unexpected AST fallback'));
    });
    const mutation = changePuzzleAttemptMutation(CATALOG);
    const args = {
      attemptId: 'att-1',
      parentId: 'pos-0',
      positionId: 'pos-1',
      command: { kind: 'play' as const, action: 'step' },
    };
    mutation.readAhead?.(scoped, args);
    await mutation.run({ tx: wrapped.tx, env: ATTEMPT_ENV }, args);
    expect(tracked.waveCount()).toBeLessThanOrEqual(2);
    expect(astLoaded).toBe(false);
    expect(appendPuzzleInteractionMutation.sealsAtWrite).toBe(true);
  } finally {
    await db.disconnect();
  }
});

test('appendPuzzleInteraction writes in 1 wave without AST fallback', async () => {
  const db = await openConformanceDb([...PUZZLE_TABLES, billingSubscriptions]);
  try {
    const env = {
      actorId: 'alice',
      accountId: 'alice',
      deviceId: 'dev-1',
      isAnon: false,
      now: () => new Date('2026-12-09T00:00:01.000Z'),
      createId: () => 'id-1',
    };
    const tracked = waveTrackingTx(db);
    let astLoaded = false;
    const wrapped = wrapMutationDbWithFallback(tracked.tx, env, () => {
      astLoaded = true;
      return Promise.reject(new Error('unexpected AST fallback'));
    });

    await appendPuzzleInteractionMutation.run(
      { tx: wrapped.tx, env },
      {
        interactionId: 'int-1',
        ownerId: 'alice',
        puzzleId: 'puz-1',
        puzzleRating: 1500,
        kind: 'moved',
        solveIdx: 0,
        uci: 'e2e4',
        correct: true,
      }
    );

    expect(tracked.waveCount()).toBe(1);
    expect(astLoaded).toBe(false);
    const [row] = await db.query(
      sql<{
        activity_order: number;
      }>`SELECT activity_order FROM chess_puzzle_interactions WHERE id = ${'int-1'}`
    );
    expect(row).toEqual({ activity_order: 1 });
  } finally {
    await db.disconnect();
  }
});

const CONTENT_ENV = {
  actorId: 'alice',
  accountId: 'alice',
  deviceId: 'dev-1',
  isAnon: false,
  now: () => new Date('2026-12-18T00:00:01.000Z'),
  createId: () => 'id-1',
  contentRules: createAppModeration(SHIPPED_TEAM_RULES),
};

async function measureContentWaves(
  db: SqlTx,
  work: (tx: SqlTx) => Promise<void>
): Promise<number> {
  const tracked = waveTrackingTx(db);
  const scopedTx = attachRequestReadScope(tracked.tx);
  let astLoaded = false;
  const wrapped = wrapMutationDbWithFallback(scopedTx, CONTENT_ENV, () => {
    astLoaded = true;
    return Promise.reject(new Error('unexpected AST fallback'));
  });
  await work(wrapped.tx);
  expect(astLoaded).toBe(false);
  return tracked.waveCount();
}

function createContentDoc(db: SqlTx): Promise<number> {
  return new Promise<number>((resolve) => {
    resolve(
      measureContentWaves(db, (tx) =>
        createPuzzleContentMutation(CATALOG).run(
          { tx, env: CONTENT_ENV },
          {
            documentId: 'doc-1',
            draftId: 'draft-0',
            gameId: 'counter',
            kind: 'puzzle',
            body: {
              title: 'Draft 0',
              description: '',
              difficulty: 'easy',
              definition: 'def-0',
            },
          }
        )
      )
    );
  });
}

test('createPuzzleContent, savePuzzleContentDraft, and startPuzzlePlaytest each complete in at most 2 waves without AST fallback', async () => {
  const db = await openConformanceDb([...CONTENT_TABLES, billingSubscriptions]);
  try {
    expect(await createContentDoc(db)).toBeLessThanOrEqual(2);

    const saveArgs = {
      documentId: 'doc-1',
      draftId: 'draft-1',
      parentId: 'draft-0',
      body: {
        title: 'Draft 1',
        description: 'updated',
        difficulty: 'medium',
        definition: 'def-1',
      },
    };
    const saveWaves = await measureContentWaves(db, (tx) => {
      savePuzzleContentDraftMutation.readAhead?.(tx, saveArgs);
      return savePuzzleContentDraftMutation.run(
        { tx, env: CONTENT_ENV },
        saveArgs
      );
    });
    expect(saveWaves).toBeLessThanOrEqual(2);

    const playtestWaves = await measureContentWaves(db, (tx) =>
      startPuzzlePlaytestMutation(CATALOG).run(
        { tx, env: CONTENT_ENV },
        {
          documentId: 'doc-1',
          draftId: 'draft-1',
          attemptId: 'att-playtest',
          positionId: 'pos-0',
        }
      )
    );
    expect(playtestWaves).toBeLessThanOrEqual(2);

    const [doc] = await db.query(
      sql<{
        working_draft_id: string;
      }>`SELECT working_draft_id FROM puzzle_content_documents WHERE id = ${'doc-1'}`
    );
    expect(doc).toEqual({ working_draft_id: 'draft-1' });
    const [attempt] = await db.query(
      sql<{
        id: string;
        source_id: string;
        activity_order: number;
      }>`SELECT id, source_id, activity_order FROM puzzle_content_attempts WHERE id = ${'att-playtest'}`
    );
    expect(attempt).toEqual({
      id: 'att-playtest',
      source_id: 'draft-1',
      activity_order: 1,
    });
  } finally {
    await db.disconnect();
  }
});

const STRICT_ATTEMPT_ENV = {
  actorId: 'alice',
  accountId: 'alice',
  deviceId: 'dev-1',
  isAnon: false,
  now: () => new Date('2026-12-19T00:00:01.000Z'),
  createId: () => 'id-1',
};

async function runStrictAttemptWaves(
  db: SqlTx,
  work: (tx: SqlTx) => Promise<void>
): Promise<number> {
  const tracked = waveTrackingTx(db);
  const noChangesReadTx: SqlTx = {
    query: (q) => tracked.tx.query(q),
    run: async (q) => {
      await tracked.tx.run(q);
      return {
        get changes(): number {
          throw new Error(`unexpected .changes read on: ${q.sql}`);
        },
        get lastInsertRowid(): number {
          throw new Error(`unexpected .lastInsertRowid read on: ${q.sql}`);
        },
      };
    },
  };
  const scopedTx = attachRequestReadScope(noChangesReadTx);
  let astLoaded = false;
  const wrapped = wrapMutationDbWithFallback(
    scopedTx,
    STRICT_ATTEMPT_ENV,
    () => {
      astLoaded = true;
      return Promise.reject(new Error('unexpected AST fallback'));
    }
  );
  await work(wrapped.tx);
  expect(astLoaded).toBe(false);
  return tracked.waveCount();
}

async function seedPublishedPuzzle(db: SqlTx): Promise<void> {
  await db.run(sql`INSERT INTO puzzle_content_documents
    (id, owner_id, game_id, kind, working_draft_id, published_revision_id, publication_count, status)
    VALUES (${'puz-1'}, ${'author'}, ${'counter'}, ${'puzzle'}, ${null}, ${'ed-1'}, ${1}, ${'published'})`);
  await db.run(sql`INSERT INTO puzzle_content_revisions
    (id, document_id, owner_id, game_id, kind, edition, title, description, difficulty, definition, rules_version)
    VALUES (${'ed-1'}, ${'puz-1'}, ${'author'}, ${'counter'}, ${'puzzle'}, ${1}, ${'Test'}, ${''}, ${'easy'}, ${'def'}, ${1})`);
}

async function runAttemptLifecycleWaves(db: SqlTx): Promise<void> {
  const env = STRICT_ATTEMPT_ENV;
  const start = startPuzzleAttemptMutation(CATALOG);
  const change = changePuzzleAttemptMutation(CATALOG);
  const restart = restartPuzzleAttemptMutation(CATALOG);
  const check = async (work: (tx: SqlTx) => Promise<void>) => {
    expect(await runStrictAttemptWaves(db, work)).toBeLessThanOrEqual(2);
  };
  await check((tx) =>
    start.run(
      { tx, env },
      {
        revisionId: 'ed-1',
        packRevisionId: null,
        attemptId: 'att-1',
        positionId: 'pos-0',
      }
    )
  );
  await check((tx) =>
    change.run(
      { tx, env },
      {
        attemptId: 'att-1',
        parentId: 'pos-0',
        positionId: 'pos-1',
        command: { kind: 'play', action: 'step' },
      }
    )
  );
  await check((tx) =>
    change.run(
      { tx, env },
      {
        attemptId: 'att-1',
        parentId: 'pos-0',
        positionId: 'pos-branch',
        command: { kind: 'play', action: 'alt' },
      }
    )
  );
  await check((tx) =>
    choosePuzzleContinuationMutation.run(
      { tx, env },
      {
        attemptId: 'att-1',
        expectedPositionId: 'pos-1',
        positionId: 'pos-branch',
        continuationId: 'pos-2',
      }
    )
  );
  await check((tx) =>
    restart.run(
      { tx, env },
      { earlierAttemptId: 'att-1', attemptId: 'att-2', positionId: 'pos-r0' }
    )
  );
}

test('startPuzzleAttempt, changePuzzleAttempt, choosePuzzleContinuation, and restartPuzzleAttempt avoid LocalWriteReplay and complete in at most 2 waves', async () => {
  const db = await openConformanceDb([...CONTENT_TABLES, billingSubscriptions]);
  try {
    await seedPublishedPuzzle(db);
    await runAttemptLifecycleWaves(db);
    const [branch] = await db.query(
      sql<{
        conflicted: number | boolean;
      }>`SELECT conflicted FROM puzzle_content_positions WHERE id = ${'pos-branch'}`
    );
    expect(Boolean(branch?.conflicted)).toBe(true);
  } finally {
    await db.disconnect();
  }
});

test('editPuzzlePack, validatePuzzleContentDraft, and publishPuzzleContent seal at write and collapse serial save waves', async () => {
  const db = await openConformanceDb([...CONTENT_TABLES, billingSubscriptions]);
  try {
    await createContentDoc(db);
    const validate = validatePuzzleContentDraftMutation(CATALOG);
    const publish = publishPuzzleContentMutation(CATALOG);
    expect(editPuzzlePackMutation.sealsAtWrite).toBe(true);
    expect(editPuzzlePackMutation.readAhead).toBeDefined();
    expect(validate.sealsAtWrite).toBe(true);
    expect(validate.readAhead).toBeDefined();
    expect(publish.sealsAtWrite).toBe(true);
    expect(publish.readAhead).toBeDefined();

    const validateWaves = await measureContentWaves(db, (tx) => {
      const args = { documentId: 'doc-1', draftId: 'draft-0' };
      validate.readAhead?.(tx, args);
      return validate.run({ tx, env: CONTENT_ENV }, args);
    });
    expect(validateWaves).toBeLessThanOrEqual(2);

    const publishWaves = await measureContentWaves(db, (tx) => {
      const args = { documentId: 'doc-1', draftId: 'draft-0' };
      publish.readAhead?.(tx, args);
      return publish.run({ tx, env: CONTENT_ENV }, args);
    });
    expect(publishWaves).toBeLessThanOrEqual(3);

    await createPuzzleContentMutation(CATALOG).run(
      { tx: db, env: CONTENT_ENV },
      {
        documentId: 'pack-1',
        draftId: 'pack-draft-0',
        gameId: 'counter',
        kind: 'pack',
        body: {
          title: 'Pack 0',
          description: '',
          difficulty: 'easy',
          definition: JSON.stringify({ items: [] }),
        },
      }
    );
    const packEditWaves = await measureContentWaves(db, (tx) => {
      const args = {
        documentId: 'pack-1',
        parentId: 'pack-draft-0',
        draftId: 'pack-draft-1',
        edit: { kind: 'add' as const, puzzleId: 'doc-1' },
      };
      editPuzzlePackMutation.readAhead?.(tx, args);
      return editPuzzlePackMutation.run({ tx, env: CONTENT_ENV }, args);
    });
    expect(packEditWaves).toBeLessThanOrEqual(3);
  } finally {
    await db.disconnect();
  }
});
