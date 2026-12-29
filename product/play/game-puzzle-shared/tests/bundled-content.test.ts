import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import {
  assertPuzzlePacks,
  type BundledPuzzlePack,
} from '@platform/turn-game-shared/game-puzzle-packs';
import { readAttemptLibrary } from '@product/game-puzzle-shared/attempt-library';
import {
  BUNDLED_OWNER_ID,
  builtInEditions,
  bundledGameId,
  isBundledContent,
} from '@product/game-puzzle-shared/bundled-content';
import { changePuzzleAttemptMutation } from '@product/game-puzzle-shared/change-attempt-mutation';
import { packProgress } from '@product/game-puzzle-shared/puzzle-pack-progress';
import { discoverContent } from '@product/game-puzzle-shared/puzzle-packs-library';
import { startPuzzleAttemptMutation as start } from '@product/game-puzzle-shared/start-attempt-mutation';
import { storedText } from '@product/moderation-shared/user-written';
import * as z from 'zod';
import { type ContentFixture, withContentFixture } from './content-fixture';
import { pileContent } from './pile-game';

const packs = (definition = 'pile:2:white'): readonly BundledPuzzlePack[] => [
  {
    id: 'starter',
    title: 'First piles',
    description: 'Take the last stones.',
    puzzles: [
      {
        id: 'starter-1',
        title: 'Two stones',
        description: '',
        difficulty: 'Gentle',
        definition,
        witness: ['take2'],
      },
      {
        id: 'starter-2',
        title: 'Three stones',
        description: '',
        difficulty: 'Gentle',
        definition: 'pile:3:white',
        witness: ['take1', 'take2'],
      },
    ],
  },
];

const rules = { rulesVersion: 1 };
const editions = builtInEditions('pile', rules, packs());
const library = { ...editions, drafts: [] };
const pack = editions.revisions.find((edition) => edition.kind === 'pack');
const first = editions.revisions.find(
  (edition) => storedText(edition.title) === 'Two stones'
);

async function publishBuiltInEditions(f: ContentFixture): Promise<void> {
  const at = '2026-01-01T00:00:00.000Z';
  for (const r of editions.revisions)
    await f.db.run(sql`INSERT INTO puzzle_content_revisions
      (id, document_id, owner_id, game_id, kind, edition, title, description, difficulty, definition, rules_version, created_at, updated_at, deleted_at)
      VALUES (${r.id}, ${r.document_id}, ${r.owner_id}, ${r.game_id}, ${r.kind}, ${r.edition}, ${r.title}, ${r.description}, ${r.difficulty}, ${r.definition}, ${r.rules_version}, ${at}, ${at}, ${null})`);
  for (const d of editions.documents)
    await f.db.run(sql`INSERT INTO puzzle_content_documents
      (id, owner_id, game_id, kind, working_draft_id, published_revision_id, publication_count, status, created_at, updated_at, deleted_at)
      VALUES (${d.id}, ${d.owner_id}, ${d.game_id}, ${d.kind}, ${null}, ${d.published_revision_id}, ${d.publication_count}, ${d.status}, ${at}, ${at}, ${null})`);
}

const withPublished = (run: (f: ContentFixture) => Promise<void>) =>
  withContentFixture(async (fixture) => {
    await publishBuiltInEditions(fixture);
    await run(fixture);
  });

test('a game publishes editions in one ordered pack, owned by no person', () => {
  expect(pack).toBeDefined();
  expect(editions.documents.every((doc) => doc.status === 'published')).toBe(
    true
  );
  expect(new Set(editions.documents.map((doc) => doc.owner_id))).toEqual(
    new Set([BUNDLED_OWNER_ID])
  );
  expect(
    discoverContent(library, 'pile').map((entry) => storedText(entry.title))
  ).toEqual(['First piles', 'Two stones', 'Three stones']);
  expect(editions.documents.every((doc) => isBundledContent(doc.id))).toBe(
    true
  );
  expect(isBundledContent('a-persons-document')).toBe(false);
});

test('editions keep their identity when built again and change it when the edition or rules change', () => {
  const again = builtInEditions('pile', rules, packs());
  expect(again).toEqual(editions);
  const changed = builtInEditions('pile', rules, packs('pile:4:white'));
  expect(changed.revisions.map((entry) => entry.id)).not.toContain(first?.id);
  expect(changed.documents.map((doc) => doc.id)).toEqual(
    editions.documents.map((doc) => doc.id)
  );
  const replayed = builtInEditions('pile', { rulesVersion: 2 }, packs());
  expect(replayed.revisions.map((entry) => entry.id)).not.toContain(first?.id);
});

test('the pack lists its puzzles by revision, in order', () => {
  const items = z
    .object({
      items: z.array(
        z.object({ puzzleId: z.string(), revisionId: z.string() })
      ),
    })
    .parse(JSON.parse(pack?.definition ?? '{}'));
  expect(items.items.map((item) => item.revisionId)).toEqual(
    editions.revisions.filter((r) => r.kind === 'puzzle').map((r) => r.id)
  );
});

test('registration refuses a seeded puzzle whose witness does not complete it', () => {
  expect(() => assertPuzzlePacks('pile', pileContent(), packs())).not.toThrow();
  expect(() =>
    assertPuzzlePacks('pile', pileContent(), packs('pile:3:white'))
  ).toThrow('needs a witness that completes it');
});

test('registration refuses an id used twice across the seeded packs', () => {
  const [one] = packs();
  if (one === undefined) throw new Error('missing pack');
  expect(() => assertPuzzlePacks('pile', pileContent(), [one, one])).toThrow(
    'used twice'
  );
});

test('a published puzzle starts, completes and counts toward pack progress', async () => {
  await withPublished(async (f) => {
    if (pack === undefined || first === undefined)
      throw new Error('missing editions');
    await f.db.transaction((tx) =>
      start(f.puzzlePacksCatalog).run(
        { tx, env: f.env },
        {
          attemptId: 'attempt',
          positionId: 'start',
          revisionId: first.id,
          packRevisionId: pack.id,
        }
      )
    );
    await f.db.transaction((tx) =>
      changePuzzleAttemptMutation(f.puzzlePacksCatalog).run(
        { tx, env: f.env },
        {
          attemptId: 'attempt',
          parentId: 'start',
          positionId: 'done',
          command: { kind: 'play', action: 'take2' },
        }
      )
    );
    const play = await readAttemptLibrary(f.db);
    expect(play.completions.map((entry) => entry.puzzle_revision_id)).toEqual([
      first.id,
    ]);
    const progress = packProgress({
      content: library,
      play,
      packRevisionId: pack.id,
    });
    expect(progress?.completedCount).toBe(1);
    expect(storedText(progress?.next?.title)).toBe('Three stones');
  });
});

test('a built-in puzzle is not started inside a pack that does not hold it', async () => {
  await withPublished(async (f) => {
    if (first === undefined) throw new Error('missing editions');
    await expect(
      f.db.transaction((tx) =>
        start(f.puzzlePacksCatalog).run(
          { tx, env: f.env },
          {
            attemptId: 'attempt',
            positionId: 'start',
            revisionId: first.id,
            packRevisionId: first.id,
          }
        )
      )
    ).rejects.toMatchObject({ code: 'PUZZLE_UNAVAILABLE' });
  });
});

test('a puzzle the database does not hold cannot be started, as nothing ships in code', async () => {
  await withContentFixture(async (f) => {
    if (pack === undefined || first === undefined)
      throw new Error('missing editions');
    for (const [attemptId, packRevisionId] of [
      ['unseeded', pack.id],
      ['unseeded-alone', null],
    ] as const)
      await expect(
        f.db.transaction((tx) =>
          start(f.puzzlePacksCatalog).run(
            { tx, env: f.env },
            {
              attemptId,
              positionId: `${attemptId}-start`,
              revisionId: first.id,
              packRevisionId,
            }
          )
        )
      ).rejects.toMatchObject({ code: 'PUZZLE_UNAVAILABLE' });
  });
});

test('before sync a guest can solve a shipped edition, but a server must know the edition', async () => {
  await withContentFixture(async ({ db, env }) => {
    if (!first || !pack) throw new Error('missing editions');
    const game = { ...pileContent(), starterPacks: packs() };
    const catalog = {
      byId: (id: string) => (id === 'pile' ? game : undefined),
    };
    const args = {
      attemptId: 'attempt',
      positionId: 'start',
      revisionId: first.id,
      packRevisionId: pack.id,
    };
    await expect(
      db.transaction((tx) =>
        start(catalog).run({ tx, env: { ...env, serverNow: env.now } }, args)
      )
    ).rejects.toMatchObject({ code: 'PUZZLE_UNAVAILABLE' });
    await db.transaction((tx) => start(catalog).run({ tx, env }, args));
    await db.transaction((tx) =>
      changePuzzleAttemptMutation(catalog).run(
        { tx, env },
        {
          attemptId: 'attempt',
          parentId: 'start',
          positionId: 'done',
          command: { kind: 'play', action: 'take2' },
        }
      )
    );
    const play = await readAttemptLibrary(db);
    expect(
      packProgress({ content: library, play, packRevisionId: pack.id })
        ?.completedCount
    ).toBe(1);
  });
});

test('replaying improves pack stars without duplicating or downgrading completion', async () => {
  await withPublished(async (f) => {
    async function solve(attemptId: string, hinted: boolean) {
      const parentId = attemptId + '-start';
      const positionId = attemptId + '-done';
      if (!first || !pack) throw new Error('missing editions');
      await f.db.transaction((tx) =>
        start(f.puzzlePacksCatalog).run(
          { tx, env: f.env },
          {
            attemptId,
            positionId: parentId,
            revisionId: first.id,
            packRevisionId: pack.id,
          }
        )
      );
      await f.db.transaction((tx) =>
        changePuzzleAttemptMutation(f.puzzlePacksCatalog).run(
          { tx, env: f.env },
          {
            attemptId,
            parentId,
            positionId,
            command: {
              kind: 'play',
              action: 'take2',
              ...(hinted ? { hint: true } : {}),
            },
          }
        )
      );
      const play = await readAttemptLibrary(f.db);
      expect(play.completions).toHaveLength(1);
      return packProgress({ content: library, play, packRevisionId: pack.id })
        ?.items[0]?.stars;
    }
    expect(await solve('assisted', true)).toBe(2);
    expect(await solve('perfect', false)).toBe(3);
    expect(await solve('repeat', true)).toBe(3);
  });
});

test('only a built-in puzzle names its game', () => {
  expect(bundledGameId('bundled:pile:starter-1')).toBe('pile');
  expect(bundledGameId('river')).toBeNull();
});
