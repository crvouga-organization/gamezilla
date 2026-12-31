import { assert } from '@platform/assert-shared/singleton';
import type { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { GUEST_INTRODUCTION_KEY } from './auth-storage-keys';

const UNDER_WAY = 'introducing:';

export function isUnmetGuest(
  store: SecureStorageStore,
  accountId: string
): boolean {
  return (
    accountId.length > 0 && store.getValue(GUEST_INTRODUCTION_KEY) === accountId
  );
}

export function isGuestIntroductionOpen(store: SecureStorageStore): boolean {
  return store.getValue(GUEST_INTRODUCTION_KEY) !== null;
}

export function keepGuestUnmet(
  store: SecureStorageStore,
  accountId: string
): Promise<void> {
  assert.nonEmptyString(accountId, 'an unmet guest needs an account id');
  return store.write(GUEST_INTRODUCTION_KEY, accountId);
}

export async function startGuestIntroduction(
  store: SecureStorageStore,
  accountId: string
): Promise<void> {
  if (!isUnmetGuest(store, accountId)) return;
  await store.write(GUEST_INTRODUCTION_KEY, `${UNDER_WAY}${accountId}`);
}

export async function finishGuestIntroduction(
  store: SecureStorageStore
): Promise<void> {
  if (!isGuestIntroductionOpen(store)) return;
  await store.write(GUEST_INTRODUCTION_KEY, null);
}

export function onGuestIntroductionChange(
  store: SecureStorageStore,
  listener: () => void
): () => void {
  return store.subscribe(GUEST_INTRODUCTION_KEY, listener);
}

export async function untilGuestIntroduced(
  store: SecureStorageStore,
  signal: AbortSignal
): Promise<void> {
  await store.hydrate(GUEST_INTRODUCTION_KEY);
  const introduced = Promise.withResolvers<void>();
  const settle = (): void => {
    if (signal.aborted || !isGuestIntroductionOpen(store)) introduced.resolve();
  };
  const stop = onGuestIntroductionChange(store, settle);
  signal.addEventListener('abort', settle, { once: true });
  settle();
  try {
    await introduced.promise;
  } finally {
    stop();
    signal.removeEventListener('abort', settle);
  }
}
