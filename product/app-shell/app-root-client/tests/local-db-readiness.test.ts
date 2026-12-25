import { expect, test } from 'bun:test';
import type { ReadySyncEngine } from '@product/app-root-client/create-sync-engine-boot-state';
import {
  createDeferredSyncEngine,
  localDbReadiness,
} from '@product/app-root-client/deferred-sync-engine';

// regression: first-visit-never-creates-a-profile
test('a first visit is ready once the database behind its stand-in opens', () => {
  const standIn = createDeferredSyncEngine();
  let opened: ReadySyncEngine | null = null;
  const ready = localDbReadiness(standIn, () => opened);
  expect(ready()).toBe(false);
  opened = { ...standIn.ready };
  expect(ready()).toBe(true);
});

test('a returning visit paints only over an open database', () => {
  expect(localDbReadiness(null, () => null)()).toBe(true);
});
