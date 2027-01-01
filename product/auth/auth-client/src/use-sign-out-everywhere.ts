import { useSecureStorageStore } from '@platform/secure-storage-client/solid';
import type { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { type Accessor, createSignal, onCleanup } from 'solid-js';
import { useAuthClientPort } from './auth-client-provider';
import { useSignOutIntent } from './sign-out-intent';

export type SignOutEverywhere = {
  readonly confirming: Accessor<boolean>;
  readonly open: () => void;
  readonly close: () => void;
  readonly confirm: () => Promise<void>;
};

function localSession(store: SecureStorageStore) {
  return {
    token: store.getValue(SESSION_TOKEN_KEY),
    owner: store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY),
  };
}

async function waitForGuest(
  store: SecureStorageStore,
  before: ReturnType<typeof localSession>,
  signal: AbortSignal
) {
  const ready = Promise.withResolvers<void>();
  const observe = () => {
    const { token, owner } = localSession(store);
    if (signal.aborted) ready.reject(signal.reason);
    else if (token !== null && token !== before.token)
      ready.reject(new Error('Sign-in changed during sign-out'));
    else if (token === null && owner !== null && owner !== before.owner)
      ready.resolve();
  };
  const stopToken = store.subscribe(SESSION_TOKEN_KEY, observe);
  const stopOwner = store.subscribe(LAST_LOCAL_ACCOUNT_ID_KEY, observe);
  signal.addEventListener('abort', observe, { once: true });
  try {
    observe();
    await ready.promise;
  } finally {
    signal.removeEventListener('abort', observe);
    stopToken();
    stopOwner();
  }
}

export function useSignOutEverywhere(): SignOutEverywhere {
  const port = useAuthClientPort();
  const intent = useSignOutIntent();
  const store = useSecureStorageStore();
  const lifetime = new AbortController();
  onCleanup(() => lifetime.abort());
  const [confirming, setConfirming] = createSignal(false);
  return {
    confirming,
    open: () => setConfirming(true),
    close: () => setConfirming(false),
    confirm: async () => {
      const before = localSession(store);
      intent.expect();
      try {
        await port.signOutEverywhere();
      } catch (error) {
        const after = localSession(store);
        if (after.owner === before.owner && after.token === before.token)
          intent.cancel();
        throw error;
      }
      await waitForGuest(store, before, lifetime.signal);
    },
  };
}
