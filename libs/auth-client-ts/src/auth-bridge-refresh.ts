import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_REFRESHED_AT_KEY,
} from '@libs/auth-shared-ts/auth-storage-keys';
import { ensureAnonAuth } from '@libs/auth-shared-ts/ensure-anon-auth-fetch';
import {
  isUnauthorizedRefreshError,
  refreshAuth,
} from '@libs/auth-shared-ts/refresh-auth-fetch';
import { shouldBindAnonUserAfterEnsure } from '@libs/auth-shared-ts/resolve-client-identity';
import { SessionCapabilityStore } from '@libs/auth-shared-ts/session-capability';
import {
  clearSignedOutNotice,
  recordSignedOutNotice,
} from '@libs/auth-shared-ts/signed-out-notice';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import { HttpNetworkError } from '@pkgs/http-client-shared-ts/http-network-error';
import type { HttpFetch } from '@pkgs/http-client-shared-ts/types';
import type { SecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import { writeSecureStorageItem } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
import { collectDeviceSnapshot } from './collect-device-snapshot';
import { triggerImmediateSessionRevalidation } from './session-invalidation';

type AuthBridgeLogger = {
  info: (msg: string, meta?: Record<string, unknown>) => void;
  warn: (msg: string, meta?: Record<string, unknown>) => void;
  error: (msg: string, meta?: Record<string, unknown>) => void;
};

export type AuthBridgeRefreshDeps = {
  apiUrl: string;
  deviceId: string;
  fetchFn: HttpFetch;
  store: SecureStorageStore;
  log: AuthBridgeLogger;
  timers: Timers;
  createId: CreateId;
  lastSyncedTokenRef: { current: string | null };
  lastSyncedAtRef?: { current: number | null };
  now?: () => number;
  inFlightRef: { current: boolean };
  pendingTokenRef: { current: string | null };
  signingInTokenRef: { current: string | null };
  signOutIntentRef: { current: boolean };
  countUnshared?: ((accountId: string) => Promise<number | null>) | undefined;
  forgetUnshared?: ((accountId: string) => Promise<void>) | undefined;
  waitUntilAvailable?: (signal?: AbortSignal | null) => Promise<void>;
};

export type AuthBridgeRefs = Pick<
  AuthBridgeRefreshDeps,
  | 'lastSyncedTokenRef'
  | 'inFlightRef'
  | 'pendingTokenRef'
  | 'signingInTokenRef'
  | 'signOutIntentRef'
> & {
  lastSyncedAtRef: { current: number | null };
};

export function createAuthBridgeRefs(): AuthBridgeRefs {
  return {
    lastSyncedTokenRef: { current: null },
    lastSyncedAtRef: { current: null },
    inFlightRef: { current: false },
    pendingTokenRef: { current: null },
    signingInTokenRef: { current: null },
    signOutIntentRef: { current: false },
  };
}

type RefreshRequest = {
  readonly token: string;
  readonly expiresAt: string | null;
  readonly externalUserId: string | null;
  readonly force: boolean;
};

const MAX_REFRESH_PASSES = Number.MAX_SAFE_INTEGER;
const MAX_RETRY_ATTEMPTS = Number.MAX_SAFE_INTEGER;

export const WARM_BOOT_REFRESH_TTL_MS = 30 * 60 * 1000;
export const FOREGROUND_REFRESH_THROTTLE_MS = 30 * 60 * 1000;

const TOKEN_EXPIRY_BUFFER_MS = 60_000;

const pendingRequests = new WeakMap<
  AuthBridgeRefreshDeps['pendingTokenRef'],
  Omit<RefreshRequest, 'force'>
>();

function readStoredAccountId(store: SecureStorageStore): string | null {
  const value = store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY);
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readStoredRefreshedAt(store: SecureStorageStore): number | null {
  const raw = store.getValue(SESSION_REFRESHED_AT_KEY);
  if (typeof raw !== 'string' || raw.length === 0) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isTokenExpiredOrNearExpiry(
  expiresAt: string | null,
  nowMs: number
): boolean {
  if (expiresAt === null) return false;
  const parsed = Date.parse(expiresAt);
  if (!Number.isFinite(parsed)) return false;
  return parsed - nowMs <= TOKEN_EXPIRY_BUFFER_MS;
}

export function resolveWarmBootRefreshedAt(args: {
  readonly deps: AuthBridgeRefreshDeps;
  readonly expiresAt: string | null;
}): number | null {
  if (args.deps.now === undefined) return null;
  if (readStoredAccountId(args.deps.store) === null) return null;
  const refreshedAt = readStoredRefreshedAt(args.deps.store);
  if (refreshedAt === null) return null;
  const nowMs = args.deps.now();
  const fresh =
    nowMs >= refreshedAt && nowMs - refreshedAt < WARM_BOOT_REFRESH_TTL_MS;
  if (!fresh || isTokenExpiredOrNearExpiry(args.expiresAt, nowMs)) return null;
  return refreshedAt;
}

export function shouldSkipForegroundRefresh(args: {
  readonly deps: AuthBridgeRefreshDeps;
  readonly expiresAt: string | null;
}): boolean {
  if (args.deps.now === undefined) return false;
  const nowMs = args.deps.now();
  const lastSyncedAt = args.deps.lastSyncedAtRef?.current ?? null;
  const recentlyRefreshed =
    args.deps.lastSyncedTokenRef.current !== null &&
    lastSyncedAt !== null &&
    nowMs >= lastSyncedAt &&
    nowMs - lastSyncedAt < FOREGROUND_REFRESH_THROTTLE_MS;
  return (
    recentlyRefreshed && !isTokenExpiredOrNearExpiry(args.expiresAt, nowMs)
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class AuthBridgeRefresh {
  constructor(private readonly deps: AuthBridgeRefreshDeps) {}

  private session(): SessionCapabilityStore {
    return new SessionCapabilityStore(this.deps.store);
  }

  async applyRefreshSuccess(args: {
    readonly token: string;
    readonly accountId: string;
    readonly expiresAt: string | null;
    readonly externalUserId: string | null;
  }): Promise<void> {
    const { token, accountId, expiresAt, externalUserId } = args;
    if (this.wantedToken() !== token) return;
    this.deps.signingInTokenRef.current = null;
    const session = this.session();
    await Promise.all([
      writeSecureStorageItem(
        this.deps.store,
        LAST_LOCAL_ACCOUNT_ID_KEY,
        accountId
      ),
      session.write({ token, expiresAt, externalUserId }),
    ]);
    if (session.readToken() !== token) {
      await writeSecureStorageItem(
        this.deps.store,
        LAST_LOCAL_ACCOUNT_ID_KEY,
        null
      );
      return;
    }
    this.deps.lastSyncedTokenRef.current = token;
    if (this.deps.now !== undefined) {
      const nowMs = this.deps.now();
      if (this.deps.lastSyncedAtRef !== undefined) {
        this.deps.lastSyncedAtRef.current = nowMs;
      }
      await writeSecureStorageItem(
        this.deps.store,
        SESSION_REFRESHED_AT_KEY,
        String(nowMs)
      );
    }
    this.deps.signOutIntentRef.current = false;
    await clearSignedOutNotice(this.deps.store);
  }

  async runRefresh(args: {
    token: string;
    expiresAt: string | null;
    externalUserId: string | null;
    force: boolean;
  }): Promise<void> {
    const { token, force } = args;
    if (!force && this.deps.lastSyncedTokenRef.current === token) return;
    if (this.session().readToken() !== token) {
      this.deps.signingInTokenRef.current = token;
    }
    if (this.deps.inFlightRef.current) {
      pendingRequests.set(this.deps.pendingTokenRef, {
        token,
        expiresAt: args.expiresAt,
        externalUserId: args.externalUserId,
      });
      this.deps.pendingTokenRef.current = token;
      return;
    }
    await this.drainRefreshes(args);
  }

  async bindLocalAccountThenEnsure(): Promise<void> {
    if (this.session().readToken() !== null) return;
    const previous = readStoredAccountId(this.deps.store);
    const localId = previous ?? this.deps.createId();
    if (previous === null) {
      await writeSecureStorageItem(
        this.deps.store,
        LAST_LOCAL_ACCOUNT_ID_KEY,
        localId
      );
    }
    await this.ensureAndMaybeAdopt({
      localId,
      adoptDifferentRemote: previous === null,
    });
  }

  async handleSignedOut(args?: {
    readonly rotateAccount?: boolean;
    readonly endedElsewhere?: boolean;
  }): Promise<void> {
    const asked = this.deps.signOutIntentRef.current;
    this.deps.signOutIntentRef.current = false;
    if (args?.endedElsewhere === true) {
      await (asked ? this.forgetUnshared() : this.noteSignedOutElsewhere());
    }
    this.deps.lastSyncedTokenRef.current = null;
    if (this.deps.lastSyncedAtRef !== undefined) {
      this.deps.lastSyncedAtRef.current = null;
    }
    this.deps.pendingTokenRef.current = null;
    this.deps.signingInTokenRef.current = null;
    try {
      await Promise.all([
        this.session().clear(),
        writeSecureStorageItem(this.deps.store, SESSION_REFRESHED_AT_KEY, null),
      ]);
    } catch (e) {
      this.deps.log.warn('clear session capability failed', {
        error: errorMessage(e),
      });
    }
    if (args?.rotateAccount === true) {
      const localId = this.deps.createId();
      await writeSecureStorageItem(
        this.deps.store,
        LAST_LOCAL_ACCOUNT_ID_KEY,
        localId
      );
      await this.ensureAndMaybeAdopt({
        localId,
        adoptDifferentRemote: true,
      });
      return;
    }
    await this.bindLocalAccountThenEnsure();
  }

  async countUnshared(): Promise<number> {
    const accountId = readStoredAccountId(this.deps.store);
    if (accountId === null || this.deps.countUnshared === undefined) return 0;
    const unshared = await this.deps.countUnshared(accountId).catch(() => null);
    return unshared ?? 0;
  }

  async forgetUnshared(): Promise<void> {
    if ((await this.countUnshared()) > 0) await this.dropUnshared();
  }

  private async drainRefreshes(first: RefreshRequest): Promise<void> {
    let pass: RefreshRequest | null = first;
    let failure: { readonly error: unknown } | null = null;
    for (let index = 0; pass !== null && index < MAX_REFRESH_PASSES; index++) {
      this.startPass(pass);
      try {
        await this.performRefreshPass(pass);
      } catch (error) {
        failure = { error };
      }
      this.deps.inFlightRef.current = false;
      pass = this.takePendingPass();
    }
    if (failure !== null) throw failure.error;
  }

  private startPass(request: RefreshRequest): void {
    if (this.session().readToken() !== request.token) {
      this.deps.signingInTokenRef.current = request.token;
    }
    this.deps.inFlightRef.current = true;
    this.deps.pendingTokenRef.current = null;
  }

  private takePendingPass(): RefreshRequest | null {
    const pending = this.deps.pendingTokenRef.current;
    this.deps.pendingTokenRef.current = null;
    const stored = pendingRequests.get(this.deps.pendingTokenRef);
    pendingRequests.delete(this.deps.pendingTokenRef);
    if (pending === null || pending === this.deps.lastSyncedTokenRef.current) {
      return null;
    }
    if (stored !== undefined && stored.token === pending) {
      return {
        token: pending,
        expiresAt: stored.expiresAt,
        externalUserId: stored.externalUserId,
        force: true,
      };
    }
    const session = this.session();
    return {
      token: pending,
      expiresAt:
        session.readToken() === pending ? session.readExpiresAt() : null,
      externalUserId:
        session.readToken() === pending ? session.readExternalUserId() : null,
      force: true,
    };
  }

  private async performRefreshPass(request: RefreshRequest): Promise<void> {
    const { token, expiresAt, externalUserId } = request;
    try {
      const accountId = await this.refreshAccountId(token);
      if (accountId === null) return;
      if (this.wantedToken() !== token) {
        this.discardStaleRefresh(this.wantedToken());
        return;
      }
      await this.applyRefreshSuccess({
        token,
        accountId,
        expiresAt,
        externalUserId,
      });
    } catch (e) {
      await this.handleRefreshFailure(e, token);
    }
  }

  private async handleRefreshFailure(
    error: unknown,
    token: string
  ): Promise<void> {
    if (isUnauthorizedRefreshError(error)) {
      this.deps.log.warn('auth/refresh unauthorized; rotating to anon', {
        error: errorMessage(error),
      });
      triggerImmediateSessionRevalidation({ reason: 'auth_error_401' });
      await this.handleSignedOut({
        rotateAccount: true,
        endedElsewhere: this.session().readToken() === token,
      });
      return;
    }
    if (error instanceof HttpNetworkError) {
      this.deps.log.info('auth/refresh deferred; connection unavailable');
      return;
    }
    this.deps.log.error('auth/refresh failed', { error: errorMessage(error) });
  }

  private async noteSignedOutElsewhere(): Promise<void> {
    const unshared = await this.countUnshared();
    await recordSignedOutNotice(this.deps.store, { unshared });
    if (unshared > 0) await this.dropUnshared();
  }

  private async dropUnshared(): Promise<void> {
    const accountId = readStoredAccountId(this.deps.store);
    if (accountId === null) return;
    try {
      await this.deps.forgetUnshared?.(accountId);
    } catch (error) {
      this.deps.log.warn('forgetting unshared changes failed', {
        error: errorMessage(error),
      });
    }
  }

  private async ensureAndMaybeAdopt(args: {
    readonly localId: string;
    readonly adoptDifferentRemote: boolean;
  }): Promise<void> {
    try {
      const userId = await this.ensureAnonUserWithRetries(args.localId);
      if (!shouldBindAnonUserAfterEnsure(this.wantedToken())) {
        this.deps.log.info('anon ensure discarded; session token present');
        return;
      }
      if (userId === args.localId) return;
      if (!args.adoptDifferentRemote) {
        this.deps.log.info('anon ensure kept local account id', {
          localId: args.localId,
          userId,
        });
        return;
      }
      await writeSecureStorageItem(
        this.deps.store,
        LAST_LOCAL_ACCOUNT_ID_KEY,
        userId
      );
    } catch (e) {
      if (e instanceof HttpNetworkError) return;
      this.deps.log.error('auth/anon/ensure failed', {
        error: errorMessage(e),
      });
    }
  }

  private wantedToken(): string | null {
    return this.deps.signingInTokenRef.current ?? this.session().readToken();
  }

  private async refreshAccountId(token: string): Promise<string | null> {
    for (let attempt = 0; attempt < MAX_RETRY_ATTEMPTS; attempt++) {
      try {
        const { accountId } = await refreshAuth({
          apiUrl: this.deps.apiUrl,
          bearerToken: token,
          deviceId: this.deps.deviceId,
          fetchFn: this.deps.fetchFn,
          deviceSnapshot: collectDeviceSnapshot(),
        });
        return accountId;
      } catch (e) {
        const waitUntilAvailable = this.deps.waitUntilAvailable;
        const retry =
          e instanceof HttpNetworkError &&
          waitUntilAvailable !== undefined &&
          this.wantedToken() === token;
        if (!retry) throw e;
        await waitUntilAvailable();
        if (this.wantedToken() !== token) return null;
      }
    }
    throw new Error('auth/refresh exhausted its retry budget');
  }

  private discardStaleRefresh(currentToken: string | null): void {
    this.deps.log.info(
      'auth/refresh discarded; session token changed during request'
    );
    if (currentToken !== null) {
      const stored = pendingRequests.get(this.deps.pendingTokenRef);
      if (stored === undefined || stored.token !== currentToken) {
        const session = this.session();
        pendingRequests.set(this.deps.pendingTokenRef, {
          token: currentToken,
          expiresAt:
            session.readToken() === currentToken
              ? session.readExpiresAt()
              : null,
          externalUserId:
            session.readToken() === currentToken
              ? session.readExternalUserId()
              : null,
        });
      }
      this.deps.pendingTokenRef.current = currentToken;
    }
  }

  private async ensureAnonUserWithRetries(userId: string): Promise<string> {
    await this.deps.waitUntilAvailable?.();
    for (let attempt = 0; attempt < MAX_RETRY_ATTEMPTS; attempt++) {
      try {
        const result = await ensureAnonAuth({
          apiUrl: this.deps.apiUrl,
          deviceId: this.deps.deviceId,
          fetchFn: this.deps.fetchFn,
          forceNew: false,
          userId,
        });
        return result.userId;
      } catch (e) {
        if (!(e instanceof HttpNetworkError)) throw e;
        if (this.deps.waitUntilAvailable === undefined) throw e;
        await this.deps.waitUntilAvailable();
      }
    }
    throw new Error('auth/anon/ensure exhausted its retry budget');
  }
}
