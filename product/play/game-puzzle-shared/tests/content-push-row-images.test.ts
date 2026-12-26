import { expect, test } from 'bun:test';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { prepareMutationPush } from '@platform/sync-engine-server/prepare-mutation-push';
import type {
  MutationDb,
  MutationEnv,
} from '@platform/sync-engine-shared/mutations-types';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { topicMapCtxFromEnv } from '@platform/sync-engine-shared/topic-map';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { changePuzzleAttemptMutation } from '@product/game-puzzle-shared/change-attempt-mutation';
import {
  SYNTHETIC_PUBLICATION_LIFETIME_MS,
  withdrawExpiredSyntheticPublication,
} from '@product/game-puzzle-shared/content-publication';
import {
  CONTENT_TOPIC_MAP,
  puzzleContentTopic,
} from '@product/game-puzzle-shared/content-topic-map';
import { publishPuzzleContentMutation } from '@product/game-puzzle-shared/publish-content-mutation';
import { savePuzzleContentDraftMutation } from '@product/game-puzzle-shared/save-content-draft-mutation';
import { startPuzzleAttemptMutation } from '@product/game-puzzle-shared/start-attempt-mutation';
import { withdrawPuzzleContentMutation } from '@product/game-puzzle-shared/withdraw-content-mutation';
import {
  CONTENT_BODY,
  type ContentFixture,
  createContentFixture,
  publishContentFixture,
  withContentFixture,
} from './content-fixture';

async function capturePush(
  fixture: ContentFixture,
  env: MutationEnv,
  nowMs: number,
  run: (tx: MutationDb) => Promise<void>
) {
  const capture = await fixture.db.transaction(async (tx) => {
    const wrapped = wrapMutationDb(tx, env);
    await run(wrapped.tx);
    return wrapped.getCapture();
  });
  return prepareMutationPush({
    db: fixture.db,
    auth: topicMapCtxFromEnv(env),
    captures: [capture],
    topicMap: CONTENT_TOPIC_MAP,
    rowImageFanout: true,
    now: () => nowMs,
  });
}

test('puzzle publication and withdrawal push full row images to discovery without leaking private documents', async () => {
  await withContentFixture(async (fixture) => {
    await reconcileSqliteSchema(fixture.db, syncEngineServerSchema);
    await createContentFixture(fixture, { id: 'river', title: 'River' });

    const publishPush = await capturePush(fixture, fixture.env, 1_000, (tx) =>
      publishPuzzleContentMutation(fixture.puzzlePacksCatalog).run(
        { tx, env: fixture.env },
        { documentId: 'river', draftId: 'river-first' }
      )
    );
    const publicRows = publishPush.rowsByTopic?.get(puzzleContentTopic);
    expect(
      publicRows?.['puzzle_content_publications']?.map((row) => row['id'])
    ).toEqual(['river']);
    expect(
      publicRows?.['puzzle_content_revisions']?.map((row) => row['id'])
    ).toEqual(['river-first']);
    expect(publicRows?.['puzzle_content_documents']).toBeUndefined();
    expect(JSON.stringify(publicRows)).not.toContain('working_draft_id');
    expect(
      publishPush.rowsByTopic
        ?.get('user:alice')
        ?.['puzzle_content_documents']?.map((row) => row['id'])
    ).toEqual(['river']);

    const withdrawPush = await capturePush(fixture, fixture.env, 2_000, (tx) =>
      withdrawPuzzleContentMutation.run(
        { tx, env: fixture.env },
        { documentId: 'river' }
      )
    );
    const withdrawnPublic = withdrawPush.rowsByTopic?.get(puzzleContentTopic);
    expect(
      withdrawnPublic?.['puzzle_content_publications']?.map(
        (row) => row['status']
      )
    ).toEqual(['withdrawn']);
    expect(withdrawnPublic?.['puzzle_content_documents']).toBeUndefined();
  });
});

test('synthetic publication expiry pushes withdrawn row images to discovery and the row owner', async () => {
  await withContentFixture(async (fixture) => {
    await reconcileSqliteSchema(fixture.db, syncEngineServerSchema);
    await reconcileOutbox(fixture.db);
    await createContentFixture(fixture, { id: 'river', title: 'River' });
    const synthEnv = {
      ...fixture.env,
      synthetic: true,
      serverNow: () => new Date(1_000),
      now: () => new Date(1_000),
    };
    await fixture.db.transaction((tx) =>
      publishPuzzleContentMutation(fixture.puzzlePacksCatalog).run(
        { tx, env: synthEnv },
        { documentId: 'river', draftId: 'river-first' }
      )
    );
    const expiryAt = 1_000 + SYNTHETIC_PUBLICATION_LIFETIME_MS;
    const systemEnv = {
      ...fixture.env,
      actorId: 'system',
      now: () => new Date(expiryAt),
    };
    const push = await capturePush(fixture, systemEnv, expiryAt, async (tx) => {
      await withdrawExpiredSyntheticPublication(tx, 'river', expiryAt);
    });
    expect(
      push.rowsByTopic
        ?.get(puzzleContentTopic)
        ?.['puzzle_content_publications']?.map((row) => row['status'])
    ).toEqual(['withdrawn']);
    expect(
      push.rowsByTopic
        ?.get('user:alice')
        ?.['puzzle_content_documents']?.map((row) => row['status'])
    ).toEqual(['withdrawn']);
    expect(push.rowsByTopic?.get('user:system')).toBeUndefined();
  });
});

test('draft edits push row images only to the owner topic', async () => {
  await withContentFixture(async (fixture) => {
    await reconcileSqliteSchema(fixture.db, syncEngineServerSchema);
    await createContentFixture(fixture, { id: 'river', title: 'River' });
    await publishContentFixture(fixture, 'river');
    const draftPush = await capturePush(fixture, fixture.env, 1_000, (tx) =>
      savePuzzleContentDraftMutation.run(
        { tx, env: fixture.env },
        {
          documentId: 'river',
          parentId: 'river-first',
          draftId: 'river-second',
          body: { ...CONTENT_BODY, title: 'River 2' },
        }
      )
    );
    expect([...draftPush.pushSeqs.keys()]).toEqual(['user:alice']);
    expect(
      draftPush.rowsByTopic
        ?.get('user:alice')
        ?.['puzzle_content_drafts']?.map((row) => row['id'])
    ).toEqual(['river-second']);
  });
});

test('puzzle attempt changes push row images only to the owner topic', async () => {
  await withContentFixture(async (fixture) => {
    await reconcileSqliteSchema(fixture.db, syncEngineServerSchema);
    await createContentFixture(fixture, { id: 'river', title: 'River' });
    await publishContentFixture(fixture, 'river');
    await fixture.db.transaction((tx) =>
      startPuzzleAttemptMutation(fixture.puzzlePacksCatalog).run(
        { tx, env: fixture.env },
        {
          attemptId: 'attempt-1',
          positionId: 'pos-0',
          revisionId: 'river-first',
          packRevisionId: null,
        }
      )
    );
    const attemptPush = await capturePush(fixture, fixture.env, 2_000, (tx) =>
      changePuzzleAttemptMutation(fixture.puzzlePacksCatalog).run(
        { tx, env: fixture.env },
        {
          attemptId: 'attempt-1',
          parentId: 'pos-0',
          positionId: 'pos-1',
          command: { kind: 'play', action: 'take1' },
        }
      )
    );
    expect([...attemptPush.pushSeqs.keys()]).toEqual(['user:alice']);
    expect(
      attemptPush.rowsByTopic
        ?.get('user:alice')
        ?.['puzzle_content_attempts']?.map((row) => row['current_position_id'])
    ).toEqual(['pos-1']);
    expect(
      attemptPush.rowsByTopic
        ?.get('user:alice')
        ?.['puzzle_content_positions']?.map((row) => row['id'])
    ).toEqual(['pos-1']);
  });
});
