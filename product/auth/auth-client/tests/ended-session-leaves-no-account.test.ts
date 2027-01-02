import { expect, test } from 'bun:test';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { AuthBridgeRefresh } from '@product/auth-client/auth-bridge-refresh';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import {
  ACCOUNT_ID,
  GUEST_ID,
  makeDeps,
  refreshSession,
  signedIn,
} from './signed-out-elsewhere-fixture';

// regression: ended-session-keeps-account-id
test('the device never holds the account without its session, so a page closed while the session ends starts as a new guest', async () => {
  const backing = createInMemorySecureStorage();
  const accountWhenTokenLeft: (string | null)[] = [];
  const store = createSecureStorageStore({
    ...backing,
    deleteItem: async (key) => {
      if (key === SESSION_TOKEN_KEY)
        accountWhenTokenLeft.push(
          await backing.getItem(LAST_LOCAL_ACCOUNT_ID_KEY)
        );
      await backing.deleteItem(key);
    },
  });
  await signedIn(store);

  await refreshSession(makeDeps(store));

  expect(accountWhenTokenLeft).toEqual([GUEST_ID]);
});

test.each(['a session ended elsewhere', 'a sign-out asked for here'])(
  'a full device forgets the account after %s',
  async (how) => {
    const backing = createInMemorySecureStorage();
    let full = false;
    const store = createSecureStorageStore({
      ...backing,
      setItem: async (key, value) => {
        if (full) throw new DOMException('full', 'QuotaExceededError');
        await backing.setItem(key, value);
      },
    });
    await signedIn(store);
    expect(await backing.getItem(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(ACCOUNT_ID);
    full = true;
    const bridge = new AuthBridgeRefresh(makeDeps(store));

    const ending =
      how === 'a sign-out asked for here'
        ? bridge.becomeGuest()
        : bridge.handleSignedOut({ rotateAccount: true });

    await expect(ending).rejects.toThrow('full');
    expect(await backing.getItem(SESSION_TOKEN_KEY)).toBeNull();
    expect(await backing.getItem(LAST_LOCAL_ACCOUNT_ID_KEY)).toBeNull();
  }
);
