import { expect, test } from 'bun:test';
import { APP as boot } from '@product/app-shell-shared/app-subs-boot';
import {
  assertWorkerContracts,
  buildContractManifest,
  missingNames,
  readCommittedContractManifest,
} from '../scripts/contract-manifest';
import {
  assertRetainedContracts,
  publishedContracts,
  requireEditions,
} from '../src/published-contracts';

const committed = readCommittedContractManifest();
const current = await buildContractManifest();

test('a release cannot package a worker that will reject its own input manifest on startup', async () => {
  await assertWorkerContracts();
  const mutation = 'mutations:updatePrivacySettings';
  const stale = {
    ...committed,
    fingerprints: { ...committed.fingerprints, [mutation]: 'previous-input' },
  };
  await expect(assertWorkerContracts(stale)).rejects.toThrow(mutation);
});

test('a release must be able to read every published game edition', async () => {
  await expect(
    assertWorkerContracts({
      ...committed,
      editions: [...committed.editions, 'retired@1'],
    })
  ).rejects.toThrow('retired@1');
});

test('the manifest contains no obsolete query or mutation names', () => {
  expect(missingNames(committed, current)).toEqual([]);
});

test('contract-manifest.json records every current name', () => {
  expect(missingNames(current, committed)).toEqual([]);
});

test('both the published and deferred API retain the same wire contracts', async () => {
  expect(current).toEqual(committed);
  expect(committed).toMatchObject(
    publishedContracts(await boot.mutations(), boot.queries)
  );
});

test('publishing cannot erase, reinterpret or silently extend a v1 contract', () => {
  const existing = {
    protocol: 4,
    queries: [],
    mutations: ['save'],
    fingerprints: { 'mutations:save': 'v1' },
  };
  expect(() =>
    assertRetainedContracts(existing, {
      ...existing,
      mutations: [],
      fingerprints: {},
    })
  ).toThrow();
  expect(() =>
    assertRetainedContracts(existing, {
      ...existing,
      fingerprints: { 'mutations:save': 'changed' },
    })
  ).toThrow();
  expect(() =>
    assertRetainedContracts(existing, { ...existing, queries: ['added'] })
  ).toThrow();
  assertRetainedContracts(
    existing,
    {
      ...existing,
      queries: ['added@v1'],
      mutations: ['save', 'save@v2'],
      fingerprints: {
        ...existing.fingerprints,
        'queries:added@v1': 'new',
        'mutations:save@v2': 'new',
      },
    },
    'publish'
  );
});

test('the deferred server retains legacy readers and only serves published editions', () => {
  const old = ['chess@0_legacy'];
  const next = [...old, 'chess@2'];
  expect(() => requireEditions(old, [], 'publish')).toThrow('Retain');
  expect(() => requireEditions(next, old)).toThrow('Retain');
  expect(() => requireEditions(old, next)).toThrow('Publish');
  requireEditions(old, next, 'publish');
  requireEditions(next, next);
});
