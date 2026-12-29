import { expect, test } from 'bun:test';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import {
  finishGuestIntroduction,
  isGuestIntroductionOpen,
  isUnmetGuest,
  keepGuestUnmet,
  startGuestIntroduction,
  untilGuestIntroduced,
} from '@product/auth-shared/guest-introduction';

const GUEST = 'guest';

function newStore() {
  return createSecureStorageStore(createInMemorySecureStorage());
}

test('a guest is unmet until the introduction starts, and it stays open until it ends', async () => {
  const store = newStore();
  expect(isUnmetGuest(store, GUEST)).toBeFalse();
  await keepGuestUnmet(store, GUEST);
  expect(isUnmetGuest(store, GUEST)).toBeTrue();
  expect(isUnmetGuest(store, 'somebody else')).toBeFalse();
  expect(isUnmetGuest(store, '')).toBeFalse();

  await startGuestIntroduction(store, 'somebody else');
  expect(isUnmetGuest(store, GUEST)).toBeTrue();
  await startGuestIntroduction(store, GUEST);
  expect(isUnmetGuest(store, GUEST)).toBeFalse();
  expect(isGuestIntroductionOpen(store)).toBeTrue();

  await finishGuestIntroduction(store);
  expect(isGuestIntroductionOpen(store)).toBeFalse();
  await finishGuestIntroduction(store);
  expect(isGuestIntroductionOpen(store)).toBeFalse();
});

test('whoever needs a known guest waits for the end of the introduction', async () => {
  const store = newStore();
  await untilGuestIntroduced(store, new AbortController().signal);

  await keepGuestUnmet(store, GUEST);
  const steps: string[] = [];
  const waiting = untilGuestIntroduced(
    store,
    new AbortController().signal
  ).then(() => steps.push('went on'));
  await startGuestIntroduction(store, GUEST);
  await Promise.resolve();
  steps.push('introduced');
  await finishGuestIntroduction(store);
  await waiting;
  expect(steps).toEqual(['introduced', 'went on']);
});

test('nobody waits any longer once they gave up', async () => {
  const store = newStore();
  await keepGuestUnmet(store, GUEST);
  const giveUp = new AbortController();
  const waiting = untilGuestIntroduced(store, giveUp.signal);
  giveUp.abort();
  await waiting;
  expect(isUnmetGuest(store, GUEST)).toBeTrue();
});
