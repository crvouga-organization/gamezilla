import { expect, test } from 'bun:test';
import { appendPuzzleInteractionMutation } from '@libs/game-puzzle-shared-ts/append-puzzle-interaction-mutation';
import { ATTEMPT_TOPIC_MAP } from '@libs/game-puzzle-shared-ts/attempt-topic-map';
import { CONTENT_TABLES } from '@libs/game-puzzle-shared-ts/content-tables';
import { CONTENT_TOPIC_MAP } from '@libs/game-puzzle-shared-ts/content-topic-map';
import { publishPuzzleContentMutation } from '@libs/game-puzzle-shared-ts/publish-content-mutation';
import { PUZZLE_TABLES } from '@libs/game-puzzle-shared-ts/puzzle-tables';
import { PUZZLE_TOPIC_MAP } from '@libs/game-puzzle-shared-ts/puzzle-topic-map';
import { startPuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/start-attempt-mutation';
import {
  createAppModeration,
  SHIPPED_TEAM_RULES,
} from '@libs/moderation-shared-ts/policy';
import { PERMISSIONS_TOPIC_MAP } from '@libs/permissions-shared-ts/topic-map';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { OUTBOX_TABLES } from '@pkgs/outbox-shared-ts/tables';
import {
  attachPipelinedCommit,
  type SqlClient,
  schedulePipelinedCommit,
} from '@pkgs/sql-client-root-shared-ts/interface';
import {
  attachRequestReadScope,
  propagateRequestMeta,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { processMutationsBatch } from '@pkgs/sync-engine-server-ts/process-mutations-batch';
import { openSaveWave } from '@pkgs/sync-engine-server-ts/save-wave';
import { mutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-registry';
import { syncEngineServerSchema } from '@pkgs/sync-engine-shared-ts/tables';
import { defineTopicMap } from '@pkgs/sync-engine-shared-ts/topic-map';
import { createPuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';
import { pileContent } from './pile-game';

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

const NOW_MS = Date.parse('2026-12-21T18:23:35.000Z');
const CATALOG = createPuzzleContentCatalog([
  { id: 'pile', puzzleContent: pileContent() },
]);

const TOPIC_MAP = defineTopicMap({
  ...PERMISSIONS_TOPIC_MAP,
  ...PUZZLE_TOPIC_MAP,
  ...ATTEMPT_TOPIC_MAP,
  ...CONTENT_TOPIC_MAP,
});

function withSealedPipelinedCommit(
  db: SqlClient,
  onSeal?: () => void
): SqlClient {
  return {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (query) => db.prepare(query),
    query: (query) => db.query(query),
    run: (query) => db.run(query),
    transaction: (fn, mode) =>
      db.transaction((tx) => {
        let sealed = false;
        const guard = <T>(work: () => Promise<T>): Promise<T> => {
          if (sealed) {
            return Promise.reject(
              new Error(
                'Transaction has already ended; queries are not permitted after transaction completion'
              )
            );
          }
          return work();
        };
        const guarded: SqlClient = propagateRequestMeta(tx, {
          connect: () => tx.connect(),
          disconnect: () => tx.disconnect(),
          prepare: (query) => tx.prepare(query),
          query: (query) => guard(() => tx.query(query)),
          run: (query) => guard(() => tx.run(query)),
          transaction: (inner) => guard(() => inner(guarded)),
        });
        attachPipelinedCommit(guarded, () => {
          sealed = true;
          onSeal?.();
        });
        return fn(guarded);
      }, mode),
  };
}

async function openServerDb(): Promise<SqlClient> {
  const db = await openConformanceDb([
    ...PUZZLE_TABLES,
    ...CONTENT_TABLES,
    billingSubscriptions,
    ...OUTBOX_TABLES,
  ]);
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  return db;
}

async function replayFinalMutation(
  db: SqlClient,
  mutationName: string,
  args: Record<string, unknown>
) {
  const startAttempt = startPuzzleAttemptMutation(CATALOG);
  const publishContent = publishPuzzleContentMutation(CATALOG);
  const registry = mutationRegistry([
    appendPuzzleInteractionMutation,
    startAttempt,
    publishContent,
  ]);
  let idSeq = 0;
  let sealCount = 0;
  const sealedDb = withSealedPipelinedCommit(db, () => {
    sealCount += 1;
  });
  const batch = await sealedDb.transaction(async (rawTx) => {
    const tx = attachRequestReadScope(rawTx);
    openSaveWave(tx, {
      topicMap: TOPIC_MAP,
      now: () => NOW_MS,
      onFinalQuerySent: () => schedulePipelinedCommit(tx),
    });
    return processMutationsBatch({
      transaction: tx,
      registry,
      auth: {
        actorId: 'guest-1',
        accountId: null,
        deviceId: 'dev-1',
        isAnon: true,
      },
      mutations: [
        {
          id: `mut-${mutationName}`,
          name: mutationName,
          args: JSON.stringify(args),
          clientId: 'dev-1',
          seq: 1,
          createdAt: new Date(NOW_MS).toISOString(),
          originTraceparent: null,
        },
      ],
      now: () => NOW_MS,
      createId: () => `id-${String(++idSeq)}`,
      contentRulesAt: () => createAppModeration(SHIPPED_TEAM_RULES),
    });
  });
  return { ...batch, sealCount };
}

test('appendPuzzleInteraction used-hint does not seal pipelined transaction before inserting chess_puzzle_interactions', async () => {
  const db = await openServerDb();
  try {
    const result = await replayFinalMutation(db, 'appendPuzzleInteraction', {
      interactionId: 'hint-1',
      ownerId: 'guest-1',
      puzzleId: 'puz-1',
      puzzleRating: 1200,
      kind: 'used-hint',
      solveIdx: 0,
      uci: null,
      correct: null,
    });
    expect(result.verdicts).toEqual([
      { mutationId: 'mut-appendPuzzleInteraction', status: 'applied' },
    ]);
    expect(result.sealCount).toBe(1);
    const interactions = await db.query(sql<{ id: string; kind: string }>`
      SELECT id, kind FROM chess_puzzle_interactions WHERE id = ${'hint-1'}
    `);
    expect(interactions).toEqual([{ id: 'hint-1', kind: 'used-hint' }]);
    const ledger = await db.query(sql<{ id: string }>`
      SELECT id FROM permissions_quota_ledger WHERE owner_id = ${'guest-1'}
    `);
    expect(ledger).toHaveLength(1);
  } finally {
    await db.disconnect();
  }
});

test('startPuzzleAttempt with quota does not seal pipelined transaction before both quota and attempt writes are sent', async () => {
  const db = await openServerDb();
  try {
    await db.run(sql`INSERT INTO puzzle_content_documents
      (id, owner_id, game_id, kind, working_draft_id, published_revision_id, publication_count, status)
      VALUES (${'puz-1'}, ${'author'}, ${'pile'}, ${'puzzle'}, ${null}, ${'rev-1'}, ${1}, ${'published'})`);
    await db.run(sql`INSERT INTO puzzle_content_revisions
      (id, document_id, owner_id, game_id, kind, edition, title, description, difficulty, definition, rules_version)
      VALUES (${'rev-1'}, ${'puz-1'}, ${'author'}, ${'pile'}, ${'puzzle'}, ${1}, ${'Test'}, ${''}, ${'easy'}, ${'pile:3:white'}, ${1})`);

    const result = await replayFinalMutation(db, 'startPuzzleAttempt', {
      attemptId: 'att-1',
      positionId: 'pos-1',
      revisionId: 'rev-1',
      packRevisionId: null,
    });
    expect(result.verdicts).toEqual([
      { mutationId: 'mut-startPuzzleAttempt', status: 'applied' },
    ]);
    expect(result.sealCount).toBe(1);
    const attempts = await db.query(sql<{ id: string }>`
      SELECT id FROM puzzle_content_attempts WHERE id = ${'att-1'}
    `);
    expect(attempts).toEqual([{ id: 'att-1' }]);
    const ledger = await db.query(sql<{ id: string }>`
      SELECT id FROM permissions_quota_ledger WHERE owner_id = ${'guest-1'}
    `);
    expect(ledger).toHaveLength(1);
  } finally {
    await db.disconnect();
  }
});

test('publishPuzzleContent for a pack over 100 items does not seal before all pack item chunks are written', async () => {
  const db = await openServerDb();
  try {
    const items: Array<{ puzzleId: string; revisionId: string }> = [];
    for (let i = 0; i < 101; i += 1) {
      const puzzleId = `puz-${String(i)}`;
      const revisionId = `rev-${String(i)}`;
      items.push({ puzzleId, revisionId });
      await db.run(sql`INSERT INTO puzzle_content_documents
        (id, owner_id, game_id, kind, working_draft_id, published_revision_id, publication_count, status)
        VALUES (${puzzleId}, ${'guest-1'}, ${'pile'}, ${'puzzle'}, ${revisionId}, ${revisionId}, ${1}, ${'published'})`);
      await db.run(sql`INSERT INTO puzzle_content_revisions
        (id, document_id, owner_id, game_id, kind, edition, title, description, difficulty, definition, rules_version)
        VALUES (${revisionId}, ${puzzleId}, ${'guest-1'}, ${'pile'}, ${'puzzle'}, ${1}, ${'P'}, ${''}, ${'Easy'}, ${'pile:3:white'}, ${1})`);
    }
    await db.run(sql`INSERT INTO puzzle_content_documents
      (id, owner_id, game_id, kind, working_draft_id, published_revision_id, publication_count, status)
      VALUES (${'pack-1'}, ${'guest-1'}, ${'pile'}, ${'pack'}, ${'pack-draft-1'}, ${null}, ${0}, ${'draft'})`);
    await db.run(sql`INSERT INTO puzzle_content_drafts
      (id, document_id, owner_id, parent_id, title, description, difficulty, definition, conflicted, validation_status, validation_issues, validation_solution)
      VALUES (${'pack-draft-1'}, ${'pack-1'}, ${'guest-1'}, ${null}, ${'Big Pack'}, ${''}, ${'Easy'}, ${JSON.stringify({ items })}, ${false}, ${'valid'}, ${'[]'}, ${null})`);

    const result = await replayFinalMutation(db, 'publishPuzzleContent', {
      documentId: 'pack-1',
      draftId: 'pack-draft-1',
    });
    expect(result.verdicts).toEqual([
      { mutationId: 'mut-publishPuzzleContent', status: 'applied' },
    ]);
    expect(result.sealCount).toBe(0);
    const written = await db.query(sql<{ c: number }>`
      SELECT COUNT(*) AS c FROM puzzle_content_pack_items WHERE pack_revision_id = ${'pack-draft-1'}
    `);
    expect(written[0]?.c).toBe(101);
  } finally {
    await db.disconnect();
  }
});
