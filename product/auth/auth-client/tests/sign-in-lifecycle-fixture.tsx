import { present } from '@platform/assert-shared/present';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import type { SecureStorage } from '@platform/secure-storage-shared/interface';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import {
  AUTH_SESSION_INITIAL,
  type AuthSessionState,
} from '@platform/sign-in-shared/auth-session-state';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { useSignInPending } from '@product/auth-client/sign-in-pending';
import {
  type UseSignInModalLifecycleResult,
  useSignInModalLifecycle,
} from '@product/auth-client/use-sign-in-modal-lifecycle';
import {
  SESSION_TOKEN_KEY,
  SIGN_IN_PENDING_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { createRouter, memoryHistory } from '@solidjs/router';
import { render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { authClientPortDouble } from './auth-client-port-double';

export type SignInReturnOptions = {
  readonly returnedAfterMs?: number;
  readonly storage?: SecureStorage;
};

export async function signInReturnFixture(options: SignInReturnOptions = {}) {
  const time = createHarnessClock();
  const store = createSecureStorageStore(
    options.storage ?? createInMemorySecureStorage()
  );
  if (options.storage === undefined)
    await store.write(
      SIGN_IN_PENDING_KEY,
      JSON.stringify({
        startedAt: '1970-01-01T00:00:00.000Z',
        returnHref: '/more/account',
      })
    );
  await store.hydrate(SESSION_TOKEN_KEY);
  time.clock.advance(options.returnedAfterMs ?? 0);
  let state: AuthSessionState = AUTH_SESSION_INITIAL;
  const listeners = new Set<() => void>();
  const publish = (next: AuthSessionState) => {
    state = next;
    for (const listener of listeners) listener();
  };
  const port = authClientPortDouble({
    provider: 'callback-fixture',
    session: {
      getSnapshot: () => state,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      refresh: async () => {},
    },
  });
  const Router = createRouter({ routes: [], history: memoryHistory() });
  function Providers(props: { readonly children: JSX.Element }): JSX.Element {
    return (
      <Router>
        {() => (
          <ClockProvider clock={time.clock} timers={time.timers}>
            <SecureStorageStoreProvider value={store}>
              <AuthClientProvider port={port}>
                {props.children}
              </AuthClientProvider>
            </SecureStorageStoreProvider>
          </ClockProvider>
        )}
      </Router>
    );
  }
  return { time, store, publish, Providers };
}

export async function signInLifecycleFixture(
  options: SignInReturnOptions = {}
) {
  const world = await signInReturnFixture(options);
  const probe: { lifecycle: UseSignInModalLifecycleResult | null } = {
    lifecycle: null,
  };
  function Probe() {
    const pending = useSignInPending();
    probe.lifecycle = useSignInModalLifecycle({
      resumePending: () => pending.isHydrated() && pending.pending() !== null,
    });
    return null;
  }
  const view = render(() => (
    <world.Providers>
      <Probe />
    </world.Providers>
  ));
  return {
    time: world.time,
    store: world.store,
    publish: world.publish,
    lifecycle: present(probe.lifecycle, 'sign-in lifecycle'),
    dispose: view.unmount,
  };
}
