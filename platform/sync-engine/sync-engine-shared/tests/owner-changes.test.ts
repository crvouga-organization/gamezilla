import { expect, test } from 'bun:test';
import {
  changesTo,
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
