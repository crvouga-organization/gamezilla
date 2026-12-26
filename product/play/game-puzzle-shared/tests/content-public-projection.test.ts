import { expect, test } from 'bun:test';
import type { Sql } from '@platform/sql-shared/sql';
import {
  topicMapCtxFromEnv,
  topicsFromWriteCapture,
} from '@platform/sync-engine-shared/topic-map';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { puzzleContentEditions } from '@product/game-puzzle-shared/content-detail-queries';
import { puzzleContentDocumentsById } from '@product/game-puzzle-shared/content-document-query';
import { puzzleContentPublished } from '@product/game-puzzle-shared/content-queries';
import { PUBLISHED_PAGE_START } from '@product/game-puzzle-shared/content-query-scope';
import {
  CONTENT_TOPIC_MAP,
  puzzleContentTopic,
} from '@product/game-puzzle-shared/content-topic-map';
import { publishPuzzleContentMutation } from '@product/game-puzzle-shared/publish-content-mutation';
import { savePuzzleContentDraftMutation } from '@product/game-puzzle-shared/save-content-draft-mutation';
import {
  CONTENT_BODY,
  type ContentFixture,
  createContentFixture,
  publishContentFixture,
  withContentFixture,
} from './content-fixture';
import { rowQuery } from './query-rows';

async function publicSnapshot(
  fixture: ContentFixture,
  scope: 'discovery' | 'edition' | 'pack picker'
) {
  const ctx = {
    db: {
      query: (query: Sql<unknown>) => fixture.db.query(rowQuery(query)),
    },
    env: { ...fixture.env, actorId: 'bob', deviceId: 'bob-phone' },
  };
  if (scope === 'discovery')
    return puzzleContentPublished.run(ctx, {
      gameId: 'pile',
      ...PUBLISHED_PAGE_START,
    });
  if (scope === 'edition')
    return puzzleContentEditions.run(ctx, { ids: ['river-first'] });
  return puzzleContentDocumentsById.run(ctx, { ids: ['river'] });
}

// regression: private-puzzle-draft-head-in-public-snapshot
test.each(['discovery', 'edition', 'pack picker'] as const)(
  'private working copies do not change the %s wire projection',
  async (scope) => {
    await withContentFixture(async (fixture) => {
      await createContentFixture(fixture, { id: 'river', title: 'River' });
      await publishContentFixture(fixture, 'river');
      const before = await publicSnapshot(fixture, scope);
      await fixture.db.transaction((tx) =>
        savePuzzleContentDraftMutation.run(
          { tx, env: { ...fixture.env, now: () => new Date(1_000) } },
          {
            documentId: 'river',
            parentId: 'river-first',
            draftId: 'private-river-next',
            body: { ...CONTENT_BODY, title: 'Private river plan' },
          }
        )
      );
      const after = await publicSnapshot(fixture, scope);
      expect(after).toEqual(before);
      expect(after['puzzle_content_publications']).toHaveLength(1);
      expect(JSON.stringify(after)).not.toContain('working_draft_id');
      expect(JSON.stringify(after)).not.toContain('private-river-next');
    });
  }
);

test('editing published content wakes its author, while publication wakes discovery', async () => {
  // regression: private-puzzle-draft-head-in-public-snapshot
  await withContentFixture(async (fixture) => {
    await createContentFixture(fixture, { id: 'river', title: 'River' });
    await publishContentFixture(fixture, 'river');
    const saved = await fixture.db.transaction(async (tx) => {
      const wrapped = wrapMutationDb(tx, fixture.env);
      await savePuzzleContentDraftMutation.run(
        { tx: wrapped.tx, env: fixture.env },
        {
          documentId: 'river',
          parentId: 'river-first',
          draftId: 'private-river-next',
          body: { ...CONTENT_BODY, title: 'Private river plan' },
        }
      );
      return wrapped.getCapture();
    });
    const topics = await topicsFromWriteCapture({
      topicMap: CONTENT_TOPIC_MAP,
      capture: saved,
      ctx: topicMapCtxFromEnv(fixture.env),
    });
    expect(topics).toEqual(['user:alice']);
    const published = await fixture.db.transaction(async (tx) => {
      const wrapped = wrapMutationDb(tx, fixture.env);
      await publishPuzzleContentMutation(fixture.puzzlePacksCatalog).run(
        { tx: wrapped.tx, env: fixture.env },
        {
          documentId: 'river',
          draftId: 'private-river-next',
        }
      );
      return wrapped.getCapture();
    });
    expect(
      await topicsFromWriteCapture({
        topicMap: CONTENT_TOPIC_MAP,
        capture: published,
        ctx: topicMapCtxFromEnv(fixture.env),
      })
    ).toEqual([puzzleContentTopic, 'user:alice']);
  });
});
