import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { FIRST_DAILY_DAY } from '@platform/turn-game-shared/daily-puzzles';
import {
  contentSubscriptionPlan,
  createContentPlanMemo,
  createPackDefinitionItemsCache,
} from '@product/game-puzzle-client/content-subscription-plan';
import { puzzlePackDailyChoice } from '@product/game-puzzle-client/puzzle-pack-daily';
import { builtInEditions } from '@product/game-puzzle-shared/bundled-content';
import type { ContentRevision } from '@product/game-puzzle-shared/content-types';
import { markWritten } from '@product/moderation-shared/user-written';
import {
  GAME_ID,
  noPages,
  PACK_ID,
  pack,
  puzzleIds,
  revision,
} from './bundled-pack-fixture';

type TestSelection = Parameters<typeof contentSubscriptionPlan>[0];

function makeSelection(
  revisions: readonly ContentRevision[],
  overrides: Partial<TestSelection> = {}
): TestSelection {
  return {
    gameId: GAME_ID,
    subject: { kind: 'library' },
    content: { documents: [], drafts: [], revisions },
    play: { attempts: [], completions: [], positions: [] },
    pages: noPages,
    ...overrides,
  } satisfies TestSelection;
}

function packDefinition(
  items: readonly { puzzleId: string; revisionId: string | null }[]
) {
  return JSON.stringify({ items });
}

test('plan memo reuses subscription and preload plans when unrelated revisions load', () => {
  const memo = createContentPlanMemo();
  const base = makeSelection([pack]);
  const subscription = memo.subscription(base);
  const preload = memo.preload(base);
  const unrelated = revision('bundled:garden:unrelated:eeeeeeee', 'puzzle', '');
  const updated = makeSelection([pack, unrelated]);
  expect(memo.subscription(updated)).toBe(subscription);
  expect(memo.preload(updated)).toBe(preload);
});

test('plan memo reuses a hydrated pack preload plan when other items load', () => {
  const otherId = 'bundled:garden:other:cccccccc';
  const otherPuzzleId = 'bundled:garden:other-0:dddddddd';
  const other = revision(
    otherId,
    'pack',
    packDefinition([
      { puzzleId: 'bundled:garden:other-0', revisionId: otherPuzzleId },
    ])
  );
  const hydrated = puzzleIds.map((id) => revision(id, 'puzzle', ''));
  const memo = createContentPlanMemo();
  const base = makeSelection([pack, other, ...hydrated]);
  const preload = memo.preload(base);
  expect(JSON.stringify(preload)).not.toContain(PACK_ID);
  expect(preload).toContainEqual({
    name: 'puzzleContentEditions',
    params: { ids: [otherId, otherPuzzleId].sort() },
  });
  const updated = makeSelection([
    pack,
    other,
    ...hydrated,
    revision('bundled:garden:unrelated:eeeeeeee', 'puzzle', ''),
  ]);
  expect(memo.preload(updated)).toBe(preload);
  const fullyHydrated = makeSelection([
    pack,
    other,
    ...hydrated,
    revision(otherPuzzleId, 'puzzle', ''),
  ]);
  const next = memo.preload(fullyHydrated);
  expect(next).not.toBe(preload);
  expect(next).toEqual([
    { name: 'puzzleContentPackProgress', params: { gameId: GAME_ID } },
  ]);
});

test('plan memo recomputes when a root pack definition changes', () => {
  const memo = createContentPlanMemo();
  const subject = {
    kind: 'edition',
    revisionId: PACK_ID,
    packRevisionId: null,
  } as const;
  const before = memo.subscription(makeSelection([pack], { subject }));
  const replacement = revision(
    PACK_ID,
    'pack',
    packDefinition([
      {
        puzzleId: 'bundled:garden:replacement',
        revisionId: 'bundled:garden:replacement:11111111',
      },
    ])
  );
  const after = memo.subscription(makeSelection([replacement], { subject }));
  expect(after).not.toBe(before);
  expect(JSON.stringify(after)).toContain(
    'bundled:garden:replacement:11111111'
  );
  expect(JSON.stringify(after)).not.toContain(
    present(puzzleIds[0], 'puzzleIds[0]')
  );
});

function draftSetup() {
  const document = {
    id: 'doc-pack',
    owner_id: 'bundled',
    game_id: GAME_ID,
    kind: 'pack' as const,
    working_draft_id: 'draft-pack',
    published_revision_id: null,
    publication_count: 0,
    status: 'draft' as const,
    published_at: null,
    deleted_at: null,
  };
  const draft = (definition: string) => ({
    id: 'draft-pack',
    document_id: 'doc-pack',
    owner_id: 'bundled',
    parent_id: null,
    title: markWritten('puzzleTitle', 'draft'),
    description: markWritten('puzzleDescription', ''),
    difficulty: '',
    definition,
    conflicted: false,
    validation_status: 'unchecked' as const,
    validation_issues: '',
    validation_solution: null,
    deleted_at: null,
  });
  const subject = { kind: 'builder', documentId: 'doc-pack' } as const;
  const content = (
    definition: string,
    extra: readonly ContentRevision[] = []
  ) => ({
    documents: [document],
    drafts: [draft(definition)],
    revisions: extra,
  });
  return { subject, content };
}

test('plan memo recomputes for builder draft edits and reuses on unrelated updates', () => {
  const { subject, content } = draftSetup();
  const memo = createContentPlanMemo();
  const before = memo.subscription(
    makeSelection([], {
      subject,
      content: content(
        packDefinition([
          {
            puzzleId: 'bundled:garden:first',
            revisionId: 'bundled:garden:first:11111111',
          },
        ])
      ),
    })
  );
  expect(JSON.stringify(before)).toContain('bundled:garden:first:11111111');
  expect(
    memo.subscription(
      makeSelection(
        [revision('bundled:garden:unrelated:eeeeeeee', 'puzzle', '')],
        {
          subject,
          content: content(
            packDefinition([
              {
                puzzleId: 'bundled:garden:first',
                revisionId: 'bundled:garden:first:11111111',
              },
            ]),
            [revision('bundled:garden:unrelated:eeeeeeee', 'puzzle', '')]
          ),
        }
      )
    )
  ).toBe(before);
  const edited = memo.subscription(
    makeSelection([], {
      subject,
      content: content(
        packDefinition([
          {
            puzzleId: 'bundled:garden:edited',
            revisionId: 'bundled:garden:edited:22222222',
          },
        ])
      ),
    })
  );
  expect(edited).not.toBe(before);
  expect(JSON.stringify(edited)).toContain('bundled:garden:edited:22222222');
  expect(JSON.stringify(edited)).not.toContain('bundled:garden:first:11111111');
});

test('plan memo keeps daily batches and recomputes only when daily ids change', () => {
  const memo = createContentPlanMemo();
  const first = memo.subscription(
    makeSelection([pack], {
      dailyEditionIds: ['bundled:garden:daily-1:aaaaaaaa'],
    })
  );
  expect(first).toContainEqual({
    name: 'puzzleContentEditions',
    params: { ids: ['bundled:garden:daily-1:aaaaaaaa'] },
  });
  const unrelated = makeSelection(
    [pack, revision('bundled:garden:unrelated:eeeeeeee', 'puzzle', '')],
    {
      dailyEditionIds: ['bundled:garden:daily-1:aaaaaaaa'],
    }
  );
  expect(memo.subscription(unrelated)).toBe(first);
  const second = memo.subscription(
    makeSelection([pack], {
      dailyEditionIds: ['bundled:garden:daily-2:aaaaaaaa'],
    })
  );
  expect(second).not.toBe(first);
  expect(second).toContainEqual({
    name: 'puzzleContentEditions',
    params: { ids: ['bundled:garden:daily-2:aaaaaaaa'] },
  });
  expect(JSON.stringify(second)).not.toContain(
    'bundled:garden:daily-1:aaaaaaaa'
  );
});

test('plan memo preserves the preload cap while advancing as packs hydrate', () => {
  const makePack = (packIndex: number, size: number) => {
    const id = `bundled:garden:pack-${String(packIndex).padStart(2, '0')}:aaaaaaaa`;
    const items = Array.from({ length: size }, (_, itemIndex) => ({
      revisionId: `bundled:garden:p-${packIndex}-${itemIndex}:bbbbbbbb`,
      puzzleId: `bundled:garden:p-${packIndex}-${itemIndex}`,
    }));
    return {
      pack: revision(id, 'pack', packDefinition(items)),
      puzzles: items.map((item) => revision(item.revisionId, 'puzzle', '')),
    };
  };
  const catalog = Array.from({ length: 18 }, (_, index) => makePack(index, 64));
  const baseRevisions = catalog.map((entry) => entry.pack);
  const memo = createContentPlanMemo();
  const wave1 = memo.preload(makeSelection(baseRevisions));
  const wave1EditionIds = wave1
    .filter((req) => req.name === 'puzzleContentEditions')
    .flatMap((req) => {
      const ids = req.params['ids'];
      return Array.isArray(ids) ? ids : [];
    });
  expect(wave1EditionIds.length).toBeGreaterThan(0);
  expect(wave1EditionIds.length).toBeLessThanOrEqual(80);
  expect(memo.preload(makeSelection(baseRevisions))).toBe(wave1);
  const wave2 = memo.preload(
    makeSelection([...baseRevisions, ...present(catalog[0], 'pack 0').puzzles])
  );
  expect(wave2).not.toBe(wave1);
  expect(JSON.stringify(wave2)).not.toContain('bundled:garden:pack-00:');
  expect(JSON.stringify(wave2)).toContain('bundled:garden:pack-01:');
});

test('decoded pack cache keys by definition text, bounds entries, and clears', () => {
  const cache = createPackDefinitionItemsCache(2);
  const firstDefinition = packDefinition([
    { puzzleId: 'a', revisionId: 'a:11111111' },
  ]);
  const secondDefinition = packDefinition([
    { puzzleId: 'b', revisionId: 'b:22222222' },
  ]);
  const thirdDefinition = packDefinition([
    { puzzleId: 'c', revisionId: 'c:33333333' },
  ]);
  const first = cache.items(firstDefinition);
  expect(cache.items(firstDefinition)).toBe(first);
  expect(first.map((item) => item.puzzleId)).toEqual(['a']);
  expect(cache.items(secondDefinition).map((item) => item.puzzleId)).toEqual([
    'b',
  ]);
  const invalid = cache.items('not json');
  expect(invalid).toEqual([]);
  expect(cache.items('not json')).toBe(invalid);
  const bounded = createPackDefinitionItemsCache(2);
  const a1 = bounded.items(firstDefinition);
  bounded.items(secondDefinition);
  bounded.items(thirdDefinition);
  const a2 = bounded.items(firstDefinition);
  expect(a2).not.toBe(a1);
  expect(a2.map((item) => item.puzzleId)).toEqual(['a']);
  const cleared = createPackDefinitionItemsCache();
  const before = cleared.items(firstDefinition);
  cleared.clear();
  expect(cleared.items(firstDefinition)).not.toBe(before);
});

test('separate plan memos share no state and clear forces recompute', () => {
  const selection = makeSelection([pack]);
  const first = createContentPlanMemo();
  const second = createContentPlanMemo();
  const plan = first.subscription(selection);
  expect(second.subscription(selection)).not.toBe(plan);
  expect(first.subscription(selection)).toBe(plan);
  first.clear();
  expect(first.subscription(selection)).not.toBe(plan);
  expect(contentSubscriptionPlan(selection)).not.toBe(plan);
});

test('daily lookup reuses a published pack and reads a replacement edition afresh', () => {
  const gameId = GAME_ID;
  const game = { daily: [{ firstNumber: 1, puzzleIds: ['one', 'two'] }] };
  const editions = builtInEditions(gameId, { rulesVersion: 1 }, [
    {
      id: 'count',
      title: 'Numbers',
      description: '',
      puzzles: ['one', 'two'].map((id) => ({
        id,
        title: id,
        description: '',
        difficulty: 'Easy',
        definition: id,
        witness: [],
      })),
    },
  ]);
  const [pack] = editions.revisions;
  if (!pack) throw new Error('missing pack');
  let reads = 0;
  const definition = pack.definition;
  const published = {
    ...pack,
    get definition() {
      reads++;
      return definition;
    },
  };
  const library = { ...editions, revisions: [published], drafts: [] };
  const first = puzzlePackDailyChoice(library, gameId, game, FIRST_DAILY_DAY);
  const second = puzzlePackDailyChoice(
    library,
    gameId,
    game,
    FIRST_DAILY_DAY + 1
  );
  expect(first?.pack).toBe(published);
  expect(second?.pack).toBe(published);
  expect(second?.item.puzzleId).not.toBe(first?.item.puzzleId);
  expect(reads).toBe(1);
  const changed = {
    ...library,
    revisions: [{ ...pack, definition: 'broken' }],
  };
  expect(
    puzzlePackDailyChoice(changed, gameId, game, FIRST_DAILY_DAY)
  ).toBeNull();
});
