import { expect, test } from 'bun:test';
import sql, { type Sql } from '@platform/sql-shared/sql';
import {
  puzzleContentOwned,
  puzzleContentPublished,
} from '@product/game-puzzle-shared/content-queries';
import { PUBLISHED_PAGE_START } from '@product/game-puzzle-shared/content-query-scope';
import {
  readContentDocument,
  readContentRevision,
} from '@product/game-puzzle-shared/content-store';
import { publishPuzzleContentMutation as publish } from '@product/game-puzzle-shared/publish-content-mutation';
import { savePuzzleContentDraftMutation as save } from '@product/game-puzzle-shared/save-content-draft-mutation';
import { startPuzzlePlaytestMutation } from '@product/game-puzzle-shared/start-playtest-mutation';
import { validatePuzzleContentDraftMutation as validate } from '@product/game-puzzle-shared/validate-content-mutation';
import { withdrawPuzzleContentMutation as withdraw } from '@product/game-puzzle-shared/withdraw-content-mutation';
import {
  CONTENT_BODY,
  createContentFixture,
  publishContentFixture,
  withContentFixture,
} from './content-fixture';
import { rowQuery } from './query-rows';

test('the publication transaction rechecks title, game details and ownership before creating any edition', async () => {
  await withContentFixture(async (fixture) => {
    const { db, env } = fixture;
    await createContentFixture(fixture, {
      id: 'river',
      title: 'River',
      definition: 'missing details',
    });
    await expect(
      db.transaction((tx) =>
        publish(fixture.puzzlePacksCatalog).run(
          { tx, env },
          { documentId: 'river', draftId: 'river-first' }
        )
      )
    ).rejects.toMatchObject({ code: 'PUZZLE_PUBLICATION_INVALID' });
    expect(await readContentRevision(db, 'river-first')).toBeNull();
    expect(await readContentDocument(db, 'river')).toMatchObject({
      status: 'draft',
      publication_count: 0,
    });
    await createContentFixture(fixture, { id: 'valley', title: 'Valley' });
    const bob = { ...env, actorId: 'bob', deviceId: 'bob-phone' };
    await expect(
      db.transaction((tx) =>
        publish(fixture.puzzlePacksCatalog).run(
          { tx, env: bob },
          { documentId: 'valley', draftId: 'valley-first' }
        )
      )
    ).rejects.toMatchObject({ code: 'not_granted' });
    expect(await readContentRevision(db, 'valley-first')).toBeNull();
    await createContentFixture(fixture, { id: 'untitled', title: '' });
    await expect(
      db.transaction((tx) =>
        publish(fixture.puzzlePacksCatalog).run(
          { tx, env },
          { documentId: 'untitled', draftId: 'untitled-first' }
        )
      )
    ).rejects.toMatchObject({ code: 'PUZZLE_PUBLICATION_INVALID' });
  });
});

test('a pack stores its ordered edition references independently of later puzzle changes', async () => {
  await withContentFixture(async (fixture) => {
    const { db, env } = fixture;
    await createContentFixture(fixture, { id: 'river', title: 'River' });
    await createContentFixture(fixture, { id: 'valley', title: 'Valley' });
    await publishContentFixture(fixture, 'river');
    await publishContentFixture(fixture, 'valley');
    const definition = JSON.stringify({
      items: [
        { puzzleId: 'valley', revisionId: 'valley-first' },
        { puzzleId: 'river', revisionId: 'river-first' },
      ],
    });
    await createContentFixture(fixture, {
      id: 'rivers',
      title: 'Rivers',
      kind: 'pack',
      definition,
    });
    await publishContentFixture(fixture, 'rivers');
    const original = await readContentRevision(db, 'rivers-first');
    await db.transaction((tx) =>
      save.run(
        { tx, env },
        {
          documentId: 'river',
          draftId: 'river-next',
          parentId: 'river-first',
          body: { ...CONTENT_BODY, title: 'Harbor' },
        }
      )
    );
    await db.transaction((tx) =>
      publish(fixture.puzzlePacksCatalog).run(
        { tx, env },
        { documentId: 'river', draftId: 'river-next' }
      )
    );
    await db.transaction((tx) =>
      withdraw.run({ tx, env }, { documentId: 'river' })
    );
    expect(await readContentRevision(db, 'rivers-first')).toEqual(original);
    expect(original?.definition).toBe(definition);
    expect(await readContentRevision(db, 'river-first')).toMatchObject({
      title: 'River',
    });
    await createContentFixture(fixture, {
      id: 'new-pack',
      title: 'More rivers',
      kind: 'pack',
      definition,
    });
    await expect(
      publishContentFixture(fixture, 'new-pack')
    ).rejects.toMatchObject({ code: 'PUZZLE_PUBLICATION_INVALID' });
  });
});

test('a valid flag or an incomplete witness cannot authorize invalid publication', async () => {
  await withContentFixture(async (fixture) => {
    const { db, env } = fixture;
    await createContentFixture(fixture, { id: 'river', title: 'River' });
    await db.transaction((tx) =>
      validate(fixture.puzzlePacksCatalog).run(
        { tx, env },
        { documentId: 'river', draftId: 'river-first' }
      )
    );
    await db.transaction((tx) =>
      save.run(
        { tx, env },
        {
          documentId: 'river',
          parentId: 'river-first',
          draftId: 'invalid-draft',
          body: { ...CONTENT_BODY, definition: 'missing details' },
        }
      )
    );
    await expect(
      db.transaction((tx) =>
        publish(fixture.puzzlePacksCatalog).run(
          { tx, env },
          { documentId: 'river', draftId: 'invalid-draft' }
        )
      )
    ).rejects.toMatchObject({ code: 'PUZZLE_PUBLICATION_INVALID' });
    await createContentFixture(fixture, { id: 'valley', title: 'Valley' });
    await db.transaction((tx) =>
      startPuzzlePlaytestMutation(fixture.puzzlePacksCatalog).run(
        { tx, env },
        {
          documentId: 'valley',
          draftId: 'valley-first',
          attemptId: 'unfinished',
          positionId: 'unfinished-start',
        }
      )
    );
    await expect(
      db.transaction((tx) =>
        publish(fixture.puzzlePacksCatalog).run(
          { tx, env },
          {
            documentId: 'valley',
            draftId: 'valley-first',
            playtestAttemptId: 'unfinished',
          }
        )
      )
    ).rejects.toMatchObject({ code: 'PUZZLE_PUBLICATION_INVALID' });
  });
});

test('public hydration never includes draft bodies and another actor receives no private working copies', async () => {
  await withContentFixture(async (fixture) => {
    const { db, env } = fixture;
    await createContentFixture(fixture, {
      id: 'river',
      title: 'Private river',
    });
    await createContentFixture(fixture, {
      id: 'valley',
      title: 'Public valley',
    });
    await publishContentFixture(fixture, 'valley');
    const bobCtx = {
      db: { query: (q: Sql<unknown>) => db.query(rowQuery(q)) },
      env: { ...env, actorId: 'bob', deviceId: 'bob-phone' },
    };
    expect(
      await puzzleContentOwned.run(bobCtx, { gameId: 'pile', afterId: '' })
    ).toEqual({
      puzzle_content_documents: [],
      puzzle_content_publications: [],
      puzzle_content_drafts: [],
      puzzle_content_revisions: [],
    });
    const publicRows = await puzzleContentPublished.run(bobCtx, {
      gameId: 'pile',
      ...PUBLISHED_PAGE_START,
    });
    expect(publicRows['puzzle_content_drafts']).toBeUndefined();
    expect(publicRows['puzzle_content_publications']).toHaveLength(1);
    expect(publicRows['puzzle_content_revisions']).toHaveLength(1);
    expect(publicRows['puzzle_content_revisions']?.[0]?.['title']).toBe(
      'Public valley'
    );
  });
});

test('a title the rules now refuse cannot be published from an earlier draft', async () => {
  await withContentFixture(async (fixture) => {
    const earlierRules = { checkWrite: () => ({ allowed: true }) };
    await createContentFixture(
      { ...fixture, env: { ...fixture.env, contentRules: earlierRules } },
      { id: 'saved-earlier', title: 'shit maze' }
    );
    await expect(
      publishContentFixture(fixture, 'saved-earlier')
    ).rejects.toMatchObject({ code: 'PUZZLE_PUBLICATION_INVALID' });
    expect(
      await readContentRevision(fixture.db, 'saved-earlier-first')
    ).toBeNull();
  });
});

// regression: content-republish-undid-withdrawal
test('repeating a publication cannot undo withdrawal', async () => {
  await withContentFixture(async (fixture) => {
    const { db, env } = fixture;
    await createContentFixture(fixture, { id: 'river', title: 'River' });
    await publishContentFixture(fixture, 'river');
    await db.transaction((tx) =>
      withdraw.run({ tx, env }, { documentId: 'river' })
    );
    await publishContentFixture(fixture, 'river');
    expect(await readContentDocument(db, 'river')).toMatchObject({
      status: 'withdrawn',
      publication_count: 1,
    });
    expect(await readContentRevision(db, 'river-first')).toMatchObject({
      edition: 1,
      deleted_at: null,
    });
  });
});

test('republishing after an edition soft-deletion restores the revision and advances the edition', async () => {
  await withContentFixture(async (fixture) => {
    const { db, env } = fixture;
    await createContentFixture(fixture, { id: 'river', title: 'River' });
    await publishContentFixture(fixture, 'river');
    await db.transaction((tx) =>
      withdraw.run({ tx, env }, { documentId: 'river' })
    );
    await db.run(sql`
      UPDATE puzzle_content_revisions
      SET deleted_at = ${'2026-01-01T00:00:00.000Z'}
      WHERE id = ${'river-first'}
    `);
    await publishContentFixture(fixture, 'river');
    expect(await readContentDocument(db, 'river')).toMatchObject({
      status: 'published',
      publication_count: 2,
      published_revision_id: 'river-first',
    });
    expect(await readContentRevision(db, 'river-first')).toMatchObject({
      edition: 2,
      deleted_at: null,
    });
    await db.transaction((tx) =>
      withdraw.run({ tx, env }, { documentId: 'river' })
    );
    await publishContentFixture(fixture, 'river');
    expect(await readContentDocument(db, 'river')).toMatchObject({
      status: 'withdrawn',
      publication_count: 2,
    });
  });
});

// regression: replayed-publication-left-the-puzzle-a-draft
test('replaying a publication over an older document row publishes it again', async () => {
  await withContentFixture(async (fixture) => {
    const { db } = fixture;
    await createContentFixture(fixture, { id: 'river', title: 'River' });
    await publishContentFixture(fixture, 'river');
    await db.run(sql`
      UPDATE puzzle_content_documents
      SET status = ${'draft'}, publication_count = ${0}, published_revision_id = ${null}
      WHERE id = ${'river'}
    `);
    await publishContentFixture(fixture, 'river');
    expect(await readContentDocument(db, 'river')).toMatchObject({
      status: 'published',
      publication_count: 1,
      published_revision_id: 'river-first',
    });
    expect(await readContentRevision(db, 'river-first')).toMatchObject({
      edition: 1,
    });
  });
});
