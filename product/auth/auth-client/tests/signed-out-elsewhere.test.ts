import { expect, mock, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import {
  createSecureStorageStore,
  writeSecureStorageItem,
} from '@platform/secure-storage-shared/secure-storage-store';
import { AuthBridgeRefresh } from '@product/auth-client/auth-bridge-refresh';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SIGNED_OUT_NOTICE_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { SessionCapabilityStore } from '@product/auth-shared/session-capability';
import {
  ACCOUNT_ID,
  GUEST_ID,
  jsonResponse,
  makeDeps,
  noticeIn,
  refreshSession,
  signedIn,
} from './signed-out-elsewhere-fixture';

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
  const ending = refreshSession(
    makeDeps(store, {
      timers: time.timers,
      countUnshared,
      forgetUnshared,
    })
  );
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

test('a stalled first read yields to the fresh result and a late positive count cannot erase work', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const time = createHarnessClock();
  const late = Promise.withResolvers<number>();
  const countUnshared = mock(async () => 0).mockImplementationOnce(
    () => late.promise
  );
  const forgetUnshared = mock(async () => undefined);
  const bridge = new AuthBridgeRefresh(
    makeDeps(store, {
      timers: time.timers,
      countUnshared,
      forgetUnshared,
    })
  );
  const ending = bridge.handleSignedOut({
    endedElsewhere: true,
    rotateAccount: true,
  });
  time.clock.advance(5_000);
  await ending;
  expect(countUnshared).toHaveBeenCalledTimes(2);
  expect(noticeIn(store)).toEqual({ unshared: 0 });
  expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(GUEST_ID);
  late.resolve(3);
  await late.promise;
  expect(forgetUnshared).not.toHaveBeenCalled();
  expect(noticeIn(store)).toEqual({ unshared: 0 });
  expect(time.clock.pendingOneShotCount()).toBe(0);
});

test('a stalled withdrawal does not hold up revocation or claim loss', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const time = createHarnessClock();
  const started = Promise.withResolvers<AbortSignal>();
  const withdrawing = Promise.withResolvers<void>();
  const forgetUnshared = mock((_accountId: string, signal: AbortSignal) => {
    started.resolve(signal);
    return withdrawing.promise;
  });
  const ending = refreshSession(
    makeDeps(store, {
      timers: time.timers,
      countUnshared: async () => 2,
      forgetUnshared,
    })
  );
  const signal = await started.promise;
  expect(signal.aborted).toBe(false);
  expect(noticeIn(store)).toBeNull();
  time.clock.advance(5_000);
  await ending;
  expect(signal.aborted).toBe(true);
  expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(GUEST_ID);
  expect(noticeIn(store)).toEqual({ unshared: null });
  withdrawing.resolve();
  await withdrawing.promise;
  expect(forgetUnshared).toHaveBeenCalledOnce();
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
  const forgetUnshared = mock(
    async (_accountId: string, _signal: AbortSignal) => undefined
  );
  await refreshSession(makeDeps(store, { countUnshared, forgetUnshared }));
  expect(countUnshared.mock.calls).toEqual([[ACCOUNT_ID], [ACCOUNT_ID]]);
  expect(forgetUnshared.mock.calls).toEqual([
    [ACCOUNT_ID, expect.any(AbortSignal)],
  ]);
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
