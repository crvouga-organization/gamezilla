import { expect, test } from 'bun:test';
import { planTopics } from '@platform/sync-engine-client/attach-push-held-rows';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { QueryDef } from '@platform/sync-engine-shared/queries-types';

const SHARED = 'system:authors-left';

const listOf = (more: Pick<QueryDef, 'changesAlsoWith'>) =>
  defineQuery({
    hydrates: ['boards'],
    name: 'boards',
    changesWith: 'owner',
    ...more,
    run: async () => ({ boards: [] }),
  });

function followedBy(boards: ReturnType<typeof listOf>) {
  const { desired, followed } = planTopics(
    {
      queryRegistry: { boards },
      defaultEntryChannel: (_params, { actorId }) => [`user:${actorId}`],
    },
    [{ name: 'boards', params: {}, scope: 'boards-of-ada' }],
    { actorId: 'ada' },
    new Map([['boards', ['system:every-board']]])
  );
  return {
    heard: [...desired.keys()].sort(),
    decidedBy: [...(followed.get('boards-of-ada')?.topics ?? [])].sort(),
  };
}

test('a list of the owner is asked for again when the owner changes something, or something it names', () => {
  expect(followedBy(listOf({ changesAlsoWith: [SHARED] }))).toMatchObject({
    heard: expect.arrayContaining([SHARED, 'user:ada']),
    decidedBy: [SHARED, 'user:ada'],
  });
});

test('a list of the owner that names nothing else is asked for again only when the owner changes something', () => {
  const { heard, decidedBy } = followedBy(listOf({}));
  expect(heard).not.toContain(SHARED);
  expect(decidedBy).toEqual(['user:ada']);
});

test('a list that is not only the owner’s cannot name what else changes it', () => {
  expect(() =>
    defineQuery({
      hydrates: ['boards'],
      name: 'everybody',
      changesWith: 'followed',
      changesAlsoWith: [SHARED],
      run: async () => ({ boards: [] }),
    })
  ).toThrow('only a list of the owner names what else changes it');
});
