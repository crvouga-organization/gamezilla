import { expect, test } from 'bun:test';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { createPuzzlePacksCatalog } from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import { appendPuzzleInteractionMutation } from '@product/game-puzzle-shared/append-puzzle-interaction-mutation';
import { CONTENT_TABLES } from '@product/game-puzzle-shared/content-tables';
import { PUZZLE_TABLES } from '@product/game-puzzle-shared/puzzle-tables';
import { startPuzzleAttemptMutation } from '@product/game-puzzle-shared/start-attempt-mutation';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import { buildPermissionPolicy } from '@product/permissions-shared/permission-policy';
import {
  openConformanceDb,
  uniformTestLimit,
} from '@product/permissions-shared/world';
import { pileContent } from './pile-game';

const NOW_ISO = '2026-12-21T12:00:00.000Z';
const GUEST_ENV = {
  actorId: 'guest-1',
  accountId: null,
  deviceId: 'dev-1',
  isAnon: true,
  now: () => new Date(NOW_ISO),
  createId: () => 'unused',
};

const CATALOG = createPuzzlePacksCatalog([
  { id: 'pile', puzzlePacks: pileContent() },
]);

async function seedPublishedPuzzle(db: SqlTx): Promise<void> {
  await db.run(sql`INSERT INTO puzzle_content_documents
    (id, owner_id, game_id, kind, working_draft_id, published_revision_id, publication_count, status)
    VALUES (${'puz-1'}, ${'author'}, ${'pile'}, ${'puzzle'}, ${null}, ${'rev-1'}, ${1}, ${'published'})`);
  await db.run(sql`INSERT INTO puzzle_content_revisions
    (id, document_id, owner_id, game_id, kind, edition, title, description, difficulty, definition, rules_version)
    VALUES (${'rev-1'}, ${'puz-1'}, ${'author'}, ${'pile'}, ${'puzzle'}, ${1}, ${'Test'}, ${''}, ${'easy'}, ${'pile:3:white'}, ${1})`);
}

async function seedLedgerCharges(
  db: SqlTx,
  quota: string,
  count: number
): Promise<void> {
  const policy = buildPermissionPolicy({
    usageLimits: {
      puzzleHints: uniformTestLimit(5),
      puzzlesPlayed: uniformTestLimit(25),
    },
  });
  await db.run(
    sql`INSERT INTO client_config (id, value) VALUES ('permission_policy', ${JSON.stringify(policy)})`
  );
  for (let i = 0; i < count; i += 1) {
    const key = `seed-${quota}-${String(i)}`;
    await db.run(sql`
      INSERT INTO permissions_quota_ledger (
        id, owner_id, quota, idempotency_key, amount, consumed_at, policy_version
      )
      VALUES (${key}, ${GUEST_ENV.actorId}, ${quota}, ${key}, ${1}, ${NOW_ISO}, ${'v1'})
    `);
  }
}

test('appendPuzzleInteraction enforces puzzleHintUse quota for used-hint interactions', async () => {
  const db = await openConformanceDb(PUZZLE_TABLES);
  try {
    await seedLedgerCharges(db, ACTION.puzzleHintUse, 4);

    await db.transaction((tx) =>
      appendPuzzleInteractionMutation.run(
        { tx, env: GUEST_ENV },
        {
          interactionId: 'hint-5',
          ownerId: GUEST_ENV.actorId,
          puzzleId: 'puz-1',
          puzzleRating: 1200,
          kind: 'used-hint',
          solveIdx: 0,
        }
      )
    );

    let denied: unknown = null;
    try {
      await db.transaction((tx) =>
        appendPuzzleInteractionMutation.run(
          { tx, env: GUEST_ENV },
          {
            interactionId: 'hint-6',
            ownerId: GUEST_ENV.actorId,
            puzzleId: 'puz-1',
            puzzleRating: 1200,
            kind: 'used-hint',
            solveIdx: 0,
          }
        )
      );
    } catch (error) {
      denied = error;
    }

    if (!(denied instanceof MutationError)) {
      throw new Error('Expected MutationError when quota is exhausted');
    }
    expect(denied.code).toBe('quota_exhausted');

    const rows = await db.query(sql<{ id: string }>`
      SELECT id FROM chess_puzzle_interactions WHERE owner_id = ${GUEST_ENV.actorId}
    `);
    expect(rows.map((row) => row.id)).toEqual(['hint-5']);
  } finally {
    await db.disconnect();
  }
});

test('startPuzzleAttempt enforces puzzlePlayStart quota on new attempts', async () => {
  const db = await openConformanceDb(CONTENT_TABLES);
  try {
    await seedPublishedPuzzle(db);
    await seedLedgerCharges(db, ACTION.puzzlePlayStart, 24);
    const start = startPuzzleAttemptMutation(CATALOG);

    await db.transaction((tx) =>
      start.run(
        { tx, env: GUEST_ENV },
        {
          attemptId: 'att-25',
          positionId: 'pos-25',
          revisionId: 'rev-1',
          packRevisionId: null,
        }
      )
    );

    let denied: unknown = null;
    try {
      await db.transaction((tx) =>
        start.run(
          { tx, env: GUEST_ENV },
          {
            attemptId: 'att-26',
            positionId: 'pos-26',
            revisionId: 'rev-1',
            packRevisionId: null,
          }
        )
      );
    } catch (error) {
      denied = error;
    }

    if (!(denied instanceof MutationError)) {
      throw new Error('Expected MutationError when quota is exhausted');
    }
    expect(denied.code).toBe('quota_exhausted');

    const rows = await db.query(sql<{ id: string }>`
      SELECT id FROM puzzle_content_attempts WHERE owner_id = ${GUEST_ENV.actorId}
    `);
    expect(rows.map((row) => row.id)).toEqual(['att-25']);

    await db.transaction((tx) =>
      start.run(
        { tx, env: GUEST_ENV },
        {
          attemptId: 'att-25',
          positionId: 'pos-25',
          revisionId: 'rev-1',
          packRevisionId: null,
        }
      )
    );
  } finally {
    await db.disconnect();
  }
});
