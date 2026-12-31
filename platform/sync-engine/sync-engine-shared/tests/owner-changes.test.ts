import { expect, test } from 'bun:test';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import {
  changesTo,
  concernsOnlyOwner,
  isHeldByNewOwner,
  ownerChangeIds,
  ownerChangeIdsRead,
  ownerTopic,
  unannouncedChanges,
} from '@platform/sync-engine-shared/owner-changes';

test('a person has one topic, and it needs a name', () => {
  expect(ownerTopic('alice')).toBe('user:alice');
  expect(() => ownerTopic('')).toThrow();
});

test('a change to a person is counted once for each table it names', () => {
  expect(ownerChangeIds('user:alice', new Set(['notes', 'tags']))).toEqual([
    'user:alice#notes',
    'user:alice#tags',
  ]);
});

test('a change that names no table counts against every table', () => {
  expect(ownerChangeIds('user:alice', new Set())).toEqual(['user:alice#*']);
  expect(ownerChangeIdsRead('alice', ['notes'])).toEqual([
    'user:alice#*',
    'user:alice#notes',
  ]);
});

test('a change to a topic that is not a person counts for nobody', () => {
  expect(ownerChangeIds('space:lobby', new Set(['notes']))).toEqual([]);
});

test('every announced topic carries every table that changed', () => {
  expect(changesTo(['user:alice', 'user:bob'], ['notes'])).toEqual(
    new Map([
      ['user:alice', new Set(['notes'])],
      ['user:bob', new Set(['notes'])],
    ])
  );
  expect(changesTo(['user:alice'])).toEqual(
    new Map([['user:alice', new Set()]])
  );
});

test('only the people and tables an announcement left out are still owed one', () => {
  const happened = new Map([
    ['user:alice', new Set(['notes', 'tags'])],
    ['user:bob', new Set(['notes'])],
    ['user:carol', new Set(['notes'])],
  ] as const);
  expect(
    unannouncedChanges(
      happened,
      changesTo(['user:alice', 'user:carol'], ['notes'])
    )
  ).toEqual(
    new Map([
      ['user:alice', new Set(['tags'])],
      ['user:bob', new Set(['notes'])],
    ])
  );
});

const anyParams = {
  '~standard': {
    version: 1 as const,
    vendor: 'test',
    validate: (value: unknown) => ({ value }),
  },
};

function notesQuery(
  traits: Pick<
    Parameters<typeof defineQuery>[0],
    'changesWith' | 'heldByNewOwner'
  >
) {
  return defineQuery({
    hydrates: ['notes'],
    name: 'notes',
    params: anyParams,
    limit: 1,
    ...traits,
    run: async () => ({ notes: [] }),
  });
}

test('a device answers a new person itself only for lists it can know', async () => {
  const ctx = { db: { query: async () => [] }, env: { actorId: 'alice' } };
  const isHeld = (query: Parameters<typeof isHeldByNewOwner>[0]) =>
    isHeldByNewOwner(query, ctx, { id: 'held' });
  expect(await isHeld(undefined)).toBeFalse();
  expect(await isHeld(notesQuery({ changesWith: 'owner' }))).toBeTrue();
  expect(await isHeld(notesQuery({ changesWith: 'followed' }))).toBeFalse();
  expect(
    await isHeld(notesQuery({ changesWith: 'followed', heldByNewOwner: true }))
  ).toBeTrue();
  const asked: unknown[] = [];
  const looking = notesQuery({
    changesWith: 'followed',
    heldByNewOwner: async (_ctx, params) => {
      asked.push(params);
      return asked.length > 1;
    },
  });
  expect(await isHeld(looking)).toBeFalse();
  expect(await isHeld(looking)).toBeTrue();
  expect(asked).toEqual([{ id: 'held' }, { id: 'held' }]);
});

test('a change concerns its owner alone only when it says so and needs no answer', () => {
  const change = { name: 'keep', args: anyParams, run: async () => undefined };
  expect(concernsOnlyOwner(undefined)).toBeFalse();
  expect(concernsOnlyOwner(defineMutation(change))).toBeFalse();
  expect(
    concernsOnlyOwner(defineMutation({ ...change, concerns: 'owner' }))
  ).toBeTrue();
  expect(
    concernsOnlyOwner(
      defineMutation({ ...change, concerns: 'owner', requiresOnline: true })
    )
  ).toBeFalse();
});
