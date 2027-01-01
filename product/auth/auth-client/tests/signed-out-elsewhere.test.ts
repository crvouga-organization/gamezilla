import { expect, mock, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Timers } from '@platform/clock-shared/types';
import type { HttpFetch } from '@platform/http-client-shared/types';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import {
  createSecureStorageStore,
  writeSecureStorageItem,
} from '@platform/secure-storage-shared/secure-storage-store';
import {
  AuthBridgeRefresh,
  type AuthBridgeRefreshDeps,
  createAuthBridgeRefs,
} from '@product/auth-client/auth-bridge-refresh';
import { signOutIntentOf } from '@product/auth-client/sign-out-intent';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SIGNED_OUT_NOTICE_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { SessionCapabilityStore } from '@product/auth-shared/session-capability';
import { parseSignedOutNotice } from '@product/auth-shared/signed-out-notice';

const syncTimers: Timers = {
  setTimeout: (fn) => {
    fn();
    return 0;
  },
  clearTimeout: () => undefined,
  setInterval: () => 0,
  clearInterval: () => undefined,
};

const ACCOUNT_ID = '33333333-3333-4333-8333-333333333333';
const GUEST_ID = '44444444-4444-4444-8444-444444444444';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const sessionEnded: HttpFetch = async (input) => {
  const url = String(input);
  if (url.includes('/identity/refresh')) {
    return jsonResponse(401, { error: 'Invalid or expired session' });
  }
  if (url.includes('/identity/anon/ensure')) {
    return jsonResponse(200, {
      userId: GUEST_ID,
      accountId: GUEST_ID,
      isAnon: true,
    });
  }
  throw new Error(`unexpected fetch: ${url}`);
};

type Store = ReturnType<typeof createSecureStorageStore>;

function makeDeps(
  store: Store,
  extra: Partial<AuthBridgeRefreshDeps> = {}
): AuthBridgeRefreshDeps {
  return {
    apiUrl: 'http://localhost',
    deviceId: 'device-1',
    fetchFn: sessionEnded,
    store,
    log: {
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
    },
    timers: syncTimers,
    createId: () => GUEST_ID,
    ...createAuthBridgeRefs(createHarnessClock().timers),
    ...extra,
  };
}

function noticeIn(store: Store) {
  const raw = store.getValue(SIGNED_OUT_NOTICE_KEY);
  return parseSignedOutNotice(typeof raw === 'string' ? raw : null);
}

async function signedIn(store: Store): Promise<void> {
  await new SessionCapabilityStore(store).write({
    token: 'session-token',
    expiresAt: null,
    externalUserId: null,
  });
  await writeSecureStorageItem(store, LAST_LOCAL_ACCOUNT_ID_KEY, ACCOUNT_ID);
}

function refreshSession(deps: AuthBridgeRefreshDeps): Promise<void> {
  return new AuthBridgeRefresh(deps).runRefresh({
    token: 'session-token',
    expiresAt: null,
    externalUserId: null,
    force: true,
  });
}

test('a sign-in that ends without the person asking here: an ended session leaves a notice naming the changes it had not shared', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const counted: string[] = [];
  const deps = makeDeps(store, {
    countUnshared: async (accountId) => {
      counted.push(accountId);
      return 2;
    },
    forgetUnshared: async () => undefined,
  });
  await refreshSession(deps);
  expect(counted).toEqual([ACCOUNT_ID]);
  expect(noticeIn(store)).toEqual({ unshared: 2 });
  expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(GUEST_ID);
});

test('a sign-in that ends without the person asking here: changes named as not kept are forgotten before the guest arrives', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const forgotten: unknown[] = [];
  const deps = makeDeps(store, {
    countUnshared: async () => 2,
    forgetUnshared: async (accountId) => {
      forgotten.push([accountId, store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)]);
    },
  });
  await refreshSession(deps);
  expect(forgotten).toEqual([[ACCOUNT_ID, ACCOUNT_ID]]);
});

test('a sign-in that ends without the person asking here: a device with nothing unshared keeps its saved copy', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const forgotten: string[] = [];
  await refreshSession(
    makeDeps(store, {
      countUnshared: async () => 0,
      forgetUnshared: async (accountId) => {
        forgotten.push(accountId);
      },
    })
  );
  expect(forgotten).toEqual([]);
  expect(noticeIn(store)).toEqual({ unshared: 0 });
});

test('failed withdrawal still signs the device out and never promises that changes were lost', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  await refreshSession(
    makeDeps(store, {
      countUnshared: async () => 2,
      forgetUnshared: () => Promise.reject(new Error('database is closed')),
    })
  );
  expect(noticeIn(store)).toEqual({ unshared: null });
  expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(GUEST_ID);
});

test('a positive count alone cannot establish that the device discarded anything', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  await refreshSession(makeDeps(store, { countUnshared: async () => 2 }));
  expect(noticeIn(store)).toEqual({ unshared: null });
  expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(GUEST_ID);
});

test('an unreadable queue and stalled retry cannot keep a revoked session active or decide later', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const time = createHarnessClock();
  const reading = Promise.withResolvers<void>();
  const late = Promise.withResolvers<number>();
  const countUnshared = mock(() => {
    reading.resolve();
    return late.promise;
  }).mockRejectedValueOnce(new Error('unavailable'));
  const forgetUnshared = mock(async () => undefined);
  const ending = refreshSession(makeDeps(store, {
    timers: time.timers, countUnshared, forgetUnshared,
  }));
  await reading.promise;
  expect(countUnshared).toHaveBeenCalledTimes(2);
  expect(time.clock.pendingOneShotCount()).toBe(1);
  time.clock.advance(5_000);
  await ending;
  expect(time.clock.pendingOneShotCount()).toBe(0);
  expect(new SessionCapabilityStore(store).readToken()).toBeNull();
  expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(GUEST_ID);
  expect(noticeIn(store)).toEqual({ unshared: null });
  late.resolve(8);
  await late.promise;
  expect(forgetUnshared).not.toHaveBeenCalled();
  expect(noticeIn(store)).toEqual({ unshared: null });
});

test('a full notice store keeps an in-memory warning and cannot prevent guest rotation', async () => {
  const backing = createInMemorySecureStorage();
  const store = createSecureStorageStore({
    ...backing,
    setItem: async (key, value) => {
      if (key === SIGNED_OUT_NOTICE_KEY) throw new Error('storage full');
      await backing.setItem(key, value);
    },
  });
  await signedIn(store);
  await refreshSession(makeDeps(store, { countUnshared: async () => null }));
  expect(new SessionCapabilityStore(store).readToken()).toBeNull();
  expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(GUEST_ID);
  expect(noticeIn(store)).toEqual({ unshared: null });
  expect(await backing.getItem(SIGNED_OUT_NOTICE_KEY)).toBeNull();
});

test('a sign-in that ends without the person asking here: a device that cannot count its changes still tells the person', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  await refreshSession(makeDeps(store));
  expect(noticeIn(store)).toEqual({ unshared: null });
});

test('a pending count failure during review cannot stand in for a clean account and a retry can read again', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const deps = makeDeps(store, {
    countUnshared: mock(async () => 0)
      .mockRejectedValueOnce(new Error('storage closed'))
      .mockResolvedValueOnce(2)
      .mockRejectedValueOnce(new Error('storage closed again')),
  });
  const intent = signOutIntentOf(() => deps);
  await expect(intent.countUnshared()).rejects.toThrow();
  await expect(intent.countUnshared()).rejects.toThrow();
  expect(deps.signOutIntentRef.current).toBe(false);
  expect(noticeIn(store)).toBeNull();
  expect(new SessionCapabilityStore(store).readToken()).toBe('session-token');
  expect(await intent.countUnshared()).toBe(0);
});

test.each([null, Number.NaN, -1, 1.5])(
  'an unavailable or invalid pending count (%s) cannot authorize sign-out',
  async (count) => {
    const store = createSecureStorageStore(createInMemorySecureStorage());
    await signedIn(store);
    const deps = makeDeps(store, { countUnshared: async () => count });
    await expect(new AuthBridgeRefresh(deps).countUnshared()).rejects.toThrow();
    expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(ACCOUNT_ID);
  }
);

test('a rejected count cannot block a session ending or assert that unsent changes were lost or absent', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const forgetUnshared = mock(async () => undefined);
  await refreshSession(
    makeDeps(store, {
      countUnshared: async () => {
        throw new Error('storage closed');
      },
      forgetUnshared,
    })
  );
  expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(GUEST_ID);
  expect(new SessionCapabilityStore(store).readToken()).toBeNull();
  expect(noticeIn(store)).toEqual({ unshared: null });
  expect(forgetUnshared).not.toHaveBeenCalled();
});

test('an ending session checks an unreadable queue once more before leaving a change to replay on the next sign-in', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const countUnshared = mock(
    async (_accountId: string) => 2
  ).mockRejectedValueOnce(new Error('transient read failure'));
  const forgetUnshared = mock(async (_accountId: string) => undefined);
  await refreshSession(makeDeps(store, { countUnshared, forgetUnshared }));
  expect(countUnshared.mock.calls).toEqual([[ACCOUNT_ID], [ACCOUNT_ID]]);
  expect(forgetUnshared.mock.calls).toEqual([[ACCOUNT_ID]]);
  expect(noticeIn(store)).toEqual({ unshared: 2 });
});

test('a sign-out that was already requested still completes when the final cleanup cannot count', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const forgetUnshared = mock(async () => undefined);
  const deps = makeDeps(store, {
    countUnshared: async () => null,
    forgetUnshared,
    signOutIntentRef: { current: true },
  });
  await refreshSession(deps);
  expect(deps.signOutIntentRef.current).toBe(false);
  expect(new SessionCapabilityStore(store).readToken()).toBeNull();
  expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(GUEST_ID);
  expect(forgetUnshared).not.toHaveBeenCalled();
  expect(noticeIn(store)).toBeNull();
});

test.each(['here', 'everywhere'])(
  'an explicit discard when signing out %s still withdraws the reviewed changes if the cleanup read fails',
  async (scope) => {
    const store = createSecureStorageStore(createInMemorySecureStorage());
    await signedIn(store);
    const forgetUnshared = mock(async (_accountId: string) => undefined);
    const countUnshared = mock(async () => 2);
    const deps = makeDeps(store, { countUnshared, forgetUnshared });
    const intent = signOutIntentOf(() => deps);
    const confirm = intent.prepareConfirmation?.();
    expect(await intent.countUnshared()).toBe(2);
    expect(forgetUnshared).not.toHaveBeenCalled();
    expect(confirm?.(true)).toBe(true);
    intent.expect();
    countUnshared.mockRejectedValue(new Error('storage closed'));
    if (scope === 'here') await intent.forgetUnshared();
    else await refreshSession(deps);
    expect(forgetUnshared.mock.calls).toEqual([[ACCOUNT_ID]]);
    expect(noticeIn(store)).toBeNull();
    expect(deps.signOutIntentRef.confirmation).toBeUndefined();
  }
);

test('a cancelled discard does not apply to a later sign-out', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const forgetUnshared = mock(async () => undefined);
  const deps = makeDeps(store, {
    countUnshared: async () => null,
    forgetUnshared,
  });
  const intent = signOutIntentOf(() => deps);
  expect(intent.prepareConfirmation?.()(true)).toBe(true);
  intent.expect();
  intent.cancel();
  intent.expect();
  await intent.forgetUnshared();
  expect(forgetUnshared).not.toHaveBeenCalled();
});

test('refresh of the same session preserves a pending voluntary discard until the provider signs out', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const forgetUnshared = mock(async (_account: string) => undefined);
  const countUnshared = mock(async () => 2);
  const deps = makeDeps(store, { countUnshared, forgetUnshared });
  const intent = signOutIntentOf(() => deps);
  const confirm = intent.prepareConfirmation?.();
  expect(await intent.countUnshared()).toBe(2);
  expect(confirm?.(true)).toBe(true);
  intent.expect();
  await new AuthBridgeRefresh(deps).applyRefreshSuccess({
    accountId: ACCOUNT_ID, token: 'session-token', expiresAt: null, externalUserId: null,
  });
  countUnshared.mockRejectedValue(new Error('no count'));
  await refreshSession(deps);
  expect(forgetUnshared.mock.calls).toEqual([[ACCOUNT_ID]]);
  expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(GUEST_ID);
  expect(noticeIn(store)).toBeNull();
  expect(deps.signOutIntentRef.confirmation).toBeUndefined();
});

test('a successful final count of zero supersedes a previous discard decision', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const forgetUnshared = mock(async () => undefined);
  const deps = makeDeps(store, { countUnshared: async () => 0, forgetUnshared });
  const intent = signOutIntentOf(() => deps);
  expect(intent.prepareConfirmation?.()(true)).toBe(true);
  intent.expect();
  await intent.forgetUnshared();
  expect(forgetUnshared).not.toHaveBeenCalled();
  expect(deps.signOutIntentRef.confirmation).toBeUndefined();
});

test('an explicit local discard that cannot finish stays signed in and requires a new choice', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const forgetUnshared = mock(async () => undefined).mockRejectedValue(new Error('storage closed'));
  const deps = makeDeps(store, { countUnshared: async () => null, forgetUnshared });
  const intent = signOutIntentOf(() => deps);
  expect(intent.prepareConfirmation?.()(true)).toBe(true);
  intent.expect();
  await expect(intent.forgetUnshared()).rejects.toThrow(/discard/i);
  expect(deps.signOutIntentRef.current).toBe(false);
  expect(deps.signOutIntentRef.confirmation).toBeUndefined();
  expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(ACCOUNT_ID);
  expect(new SessionCapabilityStore(store).readToken()).toBe('session-token');
  expect(noticeIn(store)).toBeNull();
  forgetUnshared.mockResolvedValue(undefined);
  expect(intent.prepareConfirmation?.()(true)).toBe(true);
  intent.expect();
  await intent.forgetUnshared();
  await intent.becomeGuest();
  expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(GUEST_ID);
});

test('an account switch during review invalidates the pending count and the old confirmation', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const pending = Promise.withResolvers<number>();
  const countUnshared = mock(() => pending.promise);
  const deps = makeDeps(store, { countUnshared });
  const intent = signOutIntentOf(() => deps);
  const confirm = intent.prepareConfirmation?.();
  const reading = intent.countUnshared();
  await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, GUEST_ID);
  pending.resolve(2);
  await expect(reading).rejects.toThrow();
  expect(countUnshared).toHaveBeenCalledOnce();
  expect(confirm?.(true)).toBe(false);
  expect(deps.signOutIntentRef.confirmation).toBeUndefined();
});

test('a replacement sign-in during approved local cleanup keeps its active session', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const identity = new SessionCapabilityStore(store);
  const forgetUnshared = mock(async () => undefined);
  const deps = makeDeps(store, {
    countUnshared: async () => {
      await identity.write({
        token: 'replacement',
        expiresAt: null,
        externalUserId: null,
      });
      return 2;
    },
    forgetUnshared,
  });
  const intent = signOutIntentOf(() => deps);
  expect(intent.prepareConfirmation?.()(true)).toBe(true);
  intent.expect();
  await expect(intent.forgetUnshared()).rejects.toThrow();
  expect(deps.signOutIntentRef.current).toBe(false);
  expect(identity.readToken()).toBe('replacement');
  expect(forgetUnshared).not.toHaveBeenCalled();
});

test.each(['account', 'session'])(
  'a stale count cannot clear a replacement %s or leave it a notice',
  async (replace) => {
    const store = createSecureStorageStore(createInMemorySecureStorage());
    await signedIn(store);
    const forgetUnshared = mock(async () => undefined);
    const identity = new SessionCapabilityStore(store);
    const other = '55555555-5555-4555-8555-555555555555';
    const deps = makeDeps(store, {
      countUnshared: async () => {
        if (replace === 'account')
          await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, other);
        else
          await identity.write({
            token: 'replacement',
            expiresAt: null,
            externalUserId: null,
          });
        return 2;
      },
      forgetUnshared,
    });
    await refreshSession(deps);
    expect(forgetUnshared).not.toHaveBeenCalled();
    expect(noticeIn(store)).toBeNull();
    expect(identity.readToken()).toBe(
      replace === 'session' ? 'replacement' : 'session-token'
    );
    expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(
      replace === 'account' ? other : ACCOUNT_ID
    );
  }
);

test('a sign-in that ends without the person asking here: a sign-out the person asked for here leaves no notice', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const deps = makeDeps(store, { signOutIntentRef: { current: true } });
  await refreshSession(deps);
  expect(noticeIn(store)).toBeNull();
  expect(deps.signOutIntentRef.current).toBe(false);
});

test('signing out everywhere from here drops the changes the account had not shared, without a notice', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const forgotten: unknown[] = [];
  await refreshSession(
    makeDeps(store, {
      signOutIntentRef: { current: true },
      countUnshared: async () => 2,
      forgetUnshared: async (accountId) => {
        forgotten.push([accountId, store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)]);
      },
    })
  );
  expect(forgotten).toEqual([[ACCOUNT_ID, ACCOUNT_ID]]);
  expect(noticeIn(store)).toBeNull();
});

test('a sign-in that ends without the person asking here: a refused sign-in that never became the session leaves no notice', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await writeSecureStorageItem(store, LAST_LOCAL_ACCOUNT_ID_KEY, GUEST_ID);
  await new AuthBridgeRefresh(makeDeps(store)).runRefresh({
    token: 'new-sign-in',
    expiresAt: null,
    externalUserId: null,
    force: true,
  });
  expect(noticeIn(store)).toBeNull();
});

test('a sign-in that ends without the person asking here: signing in again clears the notice', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  await refreshSession(makeDeps(store));
  expect(noticeIn(store)).not.toBeNull();
  const signIn = makeDeps(store, {
    fetchFn: async () => jsonResponse(200, { accountId: ACCOUNT_ID }),
  });
  await new SessionCapabilityStore(store).write({
    token: 'fresh-token',
    expiresAt: null,
    externalUserId: null,
  });
  await new AuthBridgeRefresh(signIn).runRefresh({
    token: 'fresh-token',
    expiresAt: null,
    externalUserId: null,
    force: true,
  });
  expect(noticeIn(store)).toBeNull();
});
