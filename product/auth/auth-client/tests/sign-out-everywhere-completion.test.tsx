import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { AUTH_SESSION_INITIAL } from '@platform/sign-in-shared/auth-session-state';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { useSignedOutNotice } from '@product/auth-client/signed-out-notice';
import { useSignOutEverywhere } from '@product/auth-client/use-sign-out-everywhere';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
  SIGNED_OUT_NOTICE_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { cleanup } from '@solidjs/testing-library';
import { flush, untrack } from 'solid-js';
import { authClientPortDouble } from './auth-client-port-double';

afterEach(cleanup);

async function mounted() {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  store.setValue(LAST_LOCAL_ACCOUNT_ID_KEY, 'alice');
  store.setValue(SESSION_TOKEN_KEY, 'session');
  const port = authClientPortDouble({
    provider: 'test',
    session: {
      getSnapshot: () => AUTH_SESSION_INITIAL,
      refresh: async () => undefined,
      subscribe: () => () => undefined,
    },
  });
  const signOutEverywhere = mock(async () => undefined);
  const ready = Promise.withResolvers<{
    confirm: () => Promise<void>;
    noticeShown: () => boolean;
  }>();
  function Probe() {
    const { confirm } = useSignOutEverywhere();
    const { notice } = useSignedOutNotice();
    ready.resolve({ confirm, noticeShown: () => untrack(notice) !== null });
    return null;
  }
  const view = renderWithI18n(() => (
    <SecureStorageStoreProvider value={store}>
      <AuthClientProvider port={{ ...port, signOutEverywhere }}>
        <Probe />
      </AuthClientProvider>
    </SecureStorageStoreProvider>
  ));
  return { ...(await ready.promise), store, signOutEverywhere, view };
}

test('the all-devices success waits for the local capability and the original owner to leave', async () => {
  const { confirm, store, signOutEverywhere } = await mounted();
  const success = mock(() => undefined);
  const completion = confirm().then(success);
  await store.write(SIGNED_OUT_NOTICE_KEY, null);
  expect(signOutEverywhere).toHaveBeenCalledOnce();
  expect(success).not.toHaveBeenCalled();
  await store.write(SESSION_TOKEN_KEY, null);
  expect(success).not.toHaveBeenCalled();
  await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, 'guest');
  await completion;
  expect(success).toHaveBeenCalledOnce();
});

test('a replacement sign-in cannot complete the previous all-devices confirmation', async () => {
  const { confirm, store } = await mounted();
  const completion = confirm();
  store.setValue(LAST_LOCAL_ACCOUNT_ID_KEY, 'bob');
  store.setValue(SESSION_TOKEN_KEY, 'new session');
  await expect(completion).rejects.toThrow(/changed/i);
  expect(store.getValue(SESSION_TOKEN_KEY)).toBe('new session');
  expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe('bob');
});

test('a completed local handoff is recognised even before the provider answers', async () => {
  const { confirm, store, signOutEverywhere } = await mounted();
  const answer = Promise.withResolvers<undefined>();
  signOutEverywhere.mockImplementationOnce(() => answer.promise);
  const success = mock(() => undefined);
  const completion = confirm().then(success);
  await store.write(SESSION_TOKEN_KEY, null);
  await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, 'guest');
  expect(success).not.toHaveBeenCalled();
  answer.resolve(undefined);
  await completion;
  expect(success).toHaveBeenCalledOnce();
});

test('a provider failure leaves this session active and reports the failure', async () => {
  const { confirm, store, signOutEverywhere } = await mounted();
  signOutEverywhere.mockRejectedValueOnce(new Error('offline'));
  await expect(confirm()).rejects.toThrow('offline');
  expect(store.getValue(SESSION_TOKEN_KEY)).toBe('session');
  expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe('alice');
});

test('leaving the screen stops the pending confirmation without changing the session', async () => {
  const { confirm, store, view } = await mounted();
  const completion = confirm();
  await store.write(SIGNED_OUT_NOTICE_KEY, null);
  view.unmount();
  await expect(completion).rejects.toMatchObject({ name: 'AbortError' });
  expect(store.getValue(SESSION_TOKEN_KEY)).toBe('session');
});

test('the notice stays hidden while the device is still signed in', async () => {
  const { store, noticeShown } = await mounted();
  store.setValue(SIGNED_OUT_NOTICE_KEY, JSON.stringify({ unshared: 2 }));
  flush();
  expect(noticeShown()).toBe(false);
  store.setValue(SESSION_TOKEN_KEY, null);
  flush();
  expect(noticeShown()).toBe(true);
  store.setValue(SESSION_TOKEN_KEY, 'new session');
  flush();
  expect(noticeShown()).toBe(false);
});
