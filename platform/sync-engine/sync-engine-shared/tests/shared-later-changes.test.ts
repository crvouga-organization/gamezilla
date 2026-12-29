import { expect, test } from 'bun:test';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import type { ReplicatedMutationInput } from '@platform/sync-engine-shared/mutations-types';

const anything = {
  '~standard': {
    version: 1 as const,
    vendor: 'test',
    validate: (value: unknown) => ({ value }),
  },
};

const later: ReplicatedMutationInput<unknown> = {
  name: 'keepStep',
  concerns: 'owner',
  args: anything,
  sharedLater: { waitsMs: () => 1_000 },
  run: async () => undefined,
};

test('a change that concerns its owner alone may be shared later', () => {
  expect(defineMutation(later).sharedLater).toBe(later.sharedLater);
});

test('a change somebody else waits for, or that waits for an answer, may not be shared later', () => {
  const { concerns: _alone, ...ofEverybody } = later;
  for (const refused of [
    ofEverybody,
    { ...later, requiresOnline: true },
    { ...later, pendingUx: 'pending' as const },
  ])
    expect(() => defineMutation(refused)).toThrow('may be shared later');
});
