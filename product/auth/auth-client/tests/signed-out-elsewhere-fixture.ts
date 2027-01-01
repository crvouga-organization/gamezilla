import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Timers } from '@platform/clock-shared/types';
import type { HttpFetch } from '@platform/http-client-shared/types';
import {
  type SecureStorageStore as Store,
  writeSecureStorageItem,
} from '@platform/secure-storage-shared/secure-storage-store';
import {
  AuthBridgeRefresh,
  type AuthBridgeRefreshDeps,
  createAuthBridgeRefs,
} from '@product/auth-client/auth-bridge-refresh';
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

export const ACCOUNT_ID = '33333333-3333-4333-8333-333333333333';
export const GUEST_ID = '44444444-4444-4444-8444-444444444444';

export function jsonResponse(status: number, body: unknown): Response {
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

export function makeDeps(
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

export function noticeIn(store: Store) {
  const raw = store.getValue(SIGNED_OUT_NOTICE_KEY);
  return parseSignedOutNotice(typeof raw === 'string' ? raw : null);
}

export async function signedIn(store: Store): Promise<void> {
  await new SessionCapabilityStore(store).write({
    token: 'session-token',
    expiresAt: null,
    externalUserId: null,
  });
  await writeSecureStorageItem(store, LAST_LOCAL_ACCOUNT_ID_KEY, ACCOUNT_ID);
}

export function refreshSession(deps: AuthBridgeRefreshDeps): Promise<void> {
  return new AuthBridgeRefresh(deps).runRefresh({
    token: 'session-token',
    expiresAt: null,
    externalUserId: null,
    force: true,
  });
}
