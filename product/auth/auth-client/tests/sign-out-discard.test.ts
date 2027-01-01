import { expect, mock, test } from 'bun:test';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { AuthBridgeRefresh } from '@product/auth-client/auth-bridge-refresh';
import { signOutIntentOf } from '@product/auth-client/sign-out-intent';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { SessionCapabilityStore } from '@product/auth-shared/session-capability';
import {
  ACCOUNT_ID,
  GUEST_ID,
  makeDeps,
  noticeIn,
  refreshSession,
  signedIn,
} from './signed-out-elsewhere-fixture';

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

test.each(['here', 'everywhere'])(
  'an explicit discard when signing out %s still withdraws the reviewed changes if the cleanup read fails',
  async (scope) => {
    const store = createSecureStorageStore(createInMemorySecureStorage());
    await signedIn(store);
    const forgetUnshared = mock(
      async (_accountId: string, _signal: AbortSignal) => undefined
    );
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
    expect(forgetUnshared.mock.calls).toEqual([
      [ACCOUNT_ID, expect.any(AbortSignal)],
    ]);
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
  const forgetUnshared = mock(
    async (_account: string, _signal: AbortSignal) => undefined
  );
  const countUnshared = mock(async () => 2);
  const deps = makeDeps(store, { countUnshared, forgetUnshared });
  const intent = signOutIntentOf(() => deps);
  const confirm = intent.prepareConfirmation?.();
  expect(await intent.countUnshared()).toBe(2);
  expect(confirm?.(true)).toBe(true);
  intent.expect();
  await new AuthBridgeRefresh(deps).applyRefreshSuccess({
    accountId: ACCOUNT_ID,
    token: 'session-token',
    expiresAt: null,
    externalUserId: null,
  });
  countUnshared.mockRejectedValue(new Error('no count'));
  await refreshSession(deps);
  expect(forgetUnshared.mock.calls).toEqual([
    [ACCOUNT_ID, expect.any(AbortSignal)],
  ]);
  expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(GUEST_ID);
  expect(noticeIn(store)).toBeNull();
  expect(deps.signOutIntentRef.confirmation).toBeUndefined();
});

test.each(['here', 'everywhere'])(
  'sign-out %s retries only the exact changes captured for this confirmation',
  async (scope) => {
    const store = createSecureStorageStore(createInMemorySecureStorage());
    await signedIn(store);
    const reviewed = mock(async () => undefined).mockRejectedValueOnce(
      new Error('storage closed')
    );
    const reviewUnshared = mock(async () => reviewed);
    const forgetUnshared = mock(async () => undefined);
    const deps = makeDeps(store, {
      countUnshared: async () => 1,
      forgetUnshared,
      reviewUnshared,
    });
    const intent = signOutIntentOf(() => deps);
    const confirm = intent.prepareConfirmation?.();
    expect(await confirm?.read?.()).toBe(1);
    expect(reviewUnshared).toHaveBeenCalledOnce();
    expect(reviewed).not.toHaveBeenCalled();
    expect(confirm?.(true)).toBe(true);
    intent.expect();
    if (scope === 'here') await intent.forgetUnshared();
    else await refreshSession(deps);
    expect(reviewed).toHaveBeenCalledTimes(2);
    expect(reviewUnshared).toHaveBeenCalledOnce();
    expect(forgetUnshared).not.toHaveBeenCalled();
    expect(noticeIn(store)).toBeNull();
  }
);

test('an unreadable queue cannot be approved for an unrestricted discard', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const forgetUnshared = mock(async () => undefined);
  const deps = makeDeps(store, {
    countUnshared: async () => 1,
    reviewUnshared: async () => {
      throw new Error('storage closed');
    },
    forgetUnshared,
  });
  const intent = signOutIntentOf(() => deps);
  const confirm = intent.prepareConfirmation?.();
  await expect(confirm?.read?.()).rejects.toThrow('storage closed');
  expect(confirm?.(true)).toBe(false);
  expect(forgetUnshared).not.toHaveBeenCalled();
  expect(deps.signOutIntentRef.confirmation).toBeUndefined();
});

test('a successful final count of zero supersedes a previous discard decision', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const forgetUnshared = mock(async () => undefined);
  const deps = makeDeps(store, {
    countUnshared: async () => 0,
    forgetUnshared,
  });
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
  const forgetUnshared = mock(async () => undefined).mockRejectedValue(
    new Error('storage closed')
  );
  const deps = makeDeps(store, {
    countUnshared: async () => null,
    forgetUnshared,
  });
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

test('a rejected discard gets one retry on the reviewed account and none on its replacement', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const forgetUnshared = mock(
    async (_accountId: string, _signal: AbortSignal) => undefined
  ).mockRejectedValueOnce(new Error('database closing'));
  const deps = makeDeps(store, {
    countUnshared: async () => null,
    forgetUnshared,
  });
  const intent = signOutIntentOf(() => deps);
  expect(intent.prepareConfirmation?.()(true)).toBe(true);
  intent.expect();
  await intent.forgetUnshared();
  expect(forgetUnshared.mock.calls).toEqual([
    [ACCOUNT_ID, expect.any(AbortSignal)],
    [ACCOUNT_ID, expect.any(AbortSignal)],
  ]);
  forgetUnshared.mockImplementationOnce(async () => {
    await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, 'replacement');
    throw new Error('database changed');
  });
  expect(intent.prepareConfirmation?.()(true)).toBe(true);
  intent.expect();
  await expect(intent.forgetUnshared()).rejects.toThrow(/account changed/i);
  expect(forgetUnshared).toHaveBeenCalledTimes(3);
  expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe('replacement');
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

test('approval cannot move to another device during a discard retry', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  store.setValue(DEVICE_ID_KEY, 'phone');
  const forgetUnshared = mock(async () => {
    store.setValue(DEVICE_ID_KEY, 'tablet');
    throw new Error('identity changed');
  });
  const deps = makeDeps(store, {
    countUnshared: async () => null,
    forgetUnshared,
  });
  const intent = signOutIntentOf(() => deps);
  const approve = intent.prepareConfirmation?.();
  expect(approve?.(true)).toBe(true);
  intent.expect();
  await expect(intent.forgetUnshared()).rejects.toThrow();
  expect(approve?.current?.()).toBe(false);
  expect(forgetUnshared).toHaveBeenCalledOnce();
  expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(ACCOUNT_ID);
  expect(new SessionCapabilityStore(store).readToken()).toBe('session-token');
});

test('a changed device stops a remote retry while the revoked session still ends', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  store.setValue(DEVICE_ID_KEY, 'phone');
  const countUnshared = mock(async () => {
    store.setValue(DEVICE_ID_KEY, 'tablet');
    throw new Error('database closed');
  });
  const forgetUnshared = mock(async () => undefined);
  const deps = makeDeps(store, { countUnshared, forgetUnshared });
  await refreshSession(deps);
  expect(countUnshared).toHaveBeenCalledOnce();
  expect(forgetUnshared).not.toHaveBeenCalled();
  expect(new SessionCapabilityStore(store).readToken()).toBeNull();
  expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(GUEST_ID);
  expect(noticeIn(store)).toEqual({ unshared: null });
});

test('a device switch before a successful all-devices reply leaves both queues alone and ends the revoked session', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  store.setValue(DEVICE_ID_KEY, 'phone');
  const forgetUnshared = mock(async () => undefined);
  const countUnshared = mock(async () => 1);
  const deps = makeDeps(store, { countUnshared, forgetUnshared });
  const intent = signOutIntentOf(() => deps);
  expect(intent.prepareConfirmation?.()(true)).toBe(true);
  intent.expect();
  store.setValue(DEVICE_ID_KEY, 'tablet');
  await refreshSession(deps);
  expect(countUnshared).not.toHaveBeenCalled();
  expect(forgetUnshared).not.toHaveBeenCalled();
  expect(new SessionCapabilityStore(store).readToken()).toBeNull();
  expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(GUEST_ID);
  expect(noticeIn(store)).toEqual({ unshared: null });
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

test('a delayed all-devices reply cannot clear the replacement sign-in or its pending changes', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await signedIn(store);
  const forgetUnshared = mock(async () => undefined);
  const countUnshared = mock(async () => 1);
  const deps = makeDeps(store, { countUnshared, forgetUnshared });
  const intent = signOutIntentOf(() => deps);
  expect(intent.prepareConfirmation?.()(true)).toBe(true);
  intent.expect();
  const identity = new SessionCapabilityStore(store);
  await identity.write({
    token: 'replacement',
    expiresAt: null,
    externalUserId: null,
  });
  await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, 'bob');
  await new AuthBridgeRefresh(deps).handleSignedOut({
    endedElsewhere: true,
    rotateAccount: true,
  });
  expect(countUnshared).not.toHaveBeenCalled();
  expect(forgetUnshared).not.toHaveBeenCalled();
  expect(identity.readToken()).toBe('replacement');
  expect(store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe('bob');
  expect(noticeIn(store)).toBeNull();
});
