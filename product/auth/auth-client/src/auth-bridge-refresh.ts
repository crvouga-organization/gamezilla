import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import type { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { writeSecureStorageItem } from '@platform/secure-storage-shared/secure-storage-store';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import { SESSION_REFRESHED_AT_KEY, SIGNED_OUT_NOTICE_KEY } from '@product/auth-shared/auth-storage-keys';
import { finishGuestIntroduction } from '@product/auth-shared/guest-introduction';
import {
  isUnauthorizedRefreshError,
  refreshAuth,
} from '@product/auth-shared/refresh-auth-fetch';
import { SessionCapabilityStore } from '@product/auth-shared/session-capability';
import {
  clearSignedOutNotice,
  recordSignedOutNotice,
} from '@product/auth-shared/signed-out-notice';
import {
  askAgainOrGiveUp,
  askWhileWanted,
  createAskAgain,
  errorMessage,
} from './ask-again';
import { collectDeviceSnapshot } from './collect-device-snapshot';
import {
  GuestAccount,
  type GuestAccountDeps,
  type GuestAccountRefs,
  readStoredAccountId,
} from './guest-account';
import { type SessionSave, saveSession } from './save-session';
import { triggerImmediateSessionRevalidation } from './session-invalidation';

export type AuthBridgeRefreshDeps = GuestAccountDeps & {
  timers: Timers;
  reportSessionSave?: (state: SessionSave) => void;
  lastSyncedTokenRef: { current: string | null };
  lastSyncedAtRef?: { current: number | null };
  now?: () => number;
  inFlightRef: { current: boolean };
  pendingTokenRef: { current: string | null };
  signingInTokenRef: { current: string | null };
  signOutIntentRef: {
    current: boolean;
    confirmation?: { current: () => boolean; discard: boolean } | undefined;
  };
  countUnshared?: ((accountId: string) => Promise<number | null>) | undefined;
  forgetUnshared?: ((accountId: string) => Promise<void>) | undefined;
};

export type AuthBridgeRefs = Pick<
  AuthBridgeRefreshDeps,
  | 'lastSyncedTokenRef'
  | 'inFlightRef'
  | 'pendingTokenRef'
  | 'signingInTokenRef'
  | 'signOutIntentRef'
> &
  GuestAccountRefs & {
    lastSyncedAtRef: { current: number | null };
  };

export function createAuthBridgeRefs(timers: Timers): AuthBridgeRefs {
  return {
    lastSyncedTokenRef: { current: null },
    lastSyncedAtRef: { current: null },
    inFlightRef: { current: false },
    pendingTokenRef: { current: null },
    signingInTokenRef: { current: null },
    signOutIntentRef: { current: false },
    mintedIdRef: { current: null },
    askingGuestRef: { current: null },
    introducedGuestRef: { current: null },
    askAgain: createAskAgain(timers),
  };
}

type RefreshRequest = {
  readonly token: string;
  readonly expiresAt: string | null;
  readonly externalUserId: string | null;
  readonly force: boolean;
};

const MAX_REFRESH_PASSES = Number.MAX_SAFE_INTEGER;

export const SIGN_IN_TRUSTED_FOR_MS = 7 * 24 * 60 * 60 * 1000;

const SIGN_IN_PROOF_LASTS_MS = 10 * 60 * 1000;
const TOKEN_EXPIRY_BUFFER_MS = 60_000;
const SHARING_LOOKS = 10;
const SHARING_LOOK_EVERY_MS = 150;
// A device may lose its database owner while a read or withdrawal is in flight.
// Local storage must not indefinitely extend a session that has been revoked.
const LOCAL_OPERATION_MS = 5_000;

class SignOutTimeout extends Error {}
export class DiscardFailed extends Error {}

async function beforeSignOutDeadline<T>(timers: Timers, work: Promise<T>): Promise<T> {
  const timeout = Promise.withResolvers<never>();
  const timer = timers.setTimeout(
    () => timeout.reject(new SignOutTimeout('Local storage did not respond')),
    LOCAL_OPERATION_MS
  );
  try {
    return await Promise.race([work, timeout.promise]);
  } finally {
    timers.clearTimeout(timer);
  }
}

const pendingRequests = new WeakMap<
  AuthBridgeRefreshDeps['pendingTokenRef'],
  Omit<RefreshRequest, 'force'>
>();

function readStoredRefreshedAt(store: SecureStorageStore): number | null {
  const raw = store.getValue(SESSION_REFRESHED_AT_KEY);
  if (typeof raw !== 'string' || raw.length === 0) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function isTokenExpiredOrNearExpiry(
  expiresAt: string | null,
  nowMs: number
): boolean {
  if (expiresAt === null) return false;
  const parsed = Date.parse(expiresAt);
  if (!Number.isFinite(parsed)) return false;
  return parsed - nowMs <= TOKEN_EXPIRY_BUFFER_MS;
}

function isSignInTrusted(args: {
  readonly refreshedAt: number;
  readonly expiresAt: string | null;
  readonly nowMs: number;
}): boolean {
  const { refreshedAt, expiresAt, nowMs } = args;
  return (
    nowMs >= refreshedAt &&
    nowMs - refreshedAt < SIGN_IN_TRUSTED_FOR_MS &&
    !isTokenExpiredOrNearExpiry(expiresAt, nowMs)
  );
}

export function resolveWarmBootRefreshedAt(args: {
  readonly deps: AuthBridgeRefreshDeps;
  readonly expiresAt: string | null;
}): number | null {
  const { deps, expiresAt } = args;
  if (deps.now === undefined) return null;
  if (readStoredAccountId(deps.store) === null) return null;
  const refreshedAt = readStoredRefreshedAt(deps.store);
  if (refreshedAt === null) return null;
  return isSignInTrusted({ refreshedAt, expiresAt, nowMs: deps.now() })
    ? refreshedAt
    : null;
}

export function isRefreshDue(args: {
  readonly deps: AuthBridgeRefreshDeps;
  readonly expiresAt: string | null;
}): boolean {
  const { deps, expiresAt } = args;
  const refreshedAt = deps.lastSyncedAtRef?.current ?? null;
  if (deps.now === undefined || refreshedAt === null) return true;
  if (deps.lastSyncedTokenRef.current === null) return true;
  return !isSignInTrusted({ refreshedAt, expiresAt, nowMs: deps.now() });
}

export async function mustReadSessionAtBoot(
  deps: AuthBridgeRefreshDeps,
  port: Pick<AuthClientPort, 'getFreshToken'>
): Promise<boolean> {
  const refreshedAt = readStoredRefreshedAt(deps.store);
  if (deps.now === undefined || refreshedAt === null) return true;
  if (deps.now() - refreshedAt < SIGN_IN_PROOF_LASTS_MS) return true;
  const stored = new SessionCapabilityStore(deps.store).readToken();
  return (await port.getFreshToken()) !== stored;
}

export class AuthBridgeRefresh {
  private readonly guest: GuestAccount;
  private readonly again: (request: RefreshRequest) => Promise<void>;

  constructor(private readonly deps: AuthBridgeRefreshDeps) {
    assert.defined(deps.askAgain, 'a lost question about identity is repeated');
    this.guest = new GuestAccount(deps, () => this.wantedToken());
    this.again = async (request) => {
      if (this.wantedToken() !== request.token) return;
      await this.refreshNow({ ...request, force: true });
    };
  }

  private session(): SessionCapabilityStore {
    return new SessionCapabilityStore(this.deps.store);
  }

  async applyRefreshSuccess(args: {
    readonly token: string;
    readonly accountId: string;
    readonly expiresAt: string | null;
    readonly externalUserId: string | null;
  }): Promise<void> {
    const { token } = args;
    if (this.wantedToken() !== token) return;
    const sameSession = this.session().readToken() === token &&
      readStoredAccountId(this.deps.store) === args.accountId;
    this.deps.signingInTokenRef.current = null;
    if (
      !(await saveSession(this.deps.store, args, this.deps.reportSessionSave))
    )
      return;
    this.deps.lastSyncedTokenRef.current = token;
    this.deps.askAgain.forget();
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
    if (!sameSession) {
      this.deps.signOutIntentRef.current = false;
      this.deps.signOutIntentRef.confirmation = undefined;
    }
    await Promise.all([
      clearSignedOutNotice(this.deps.store),
      finishGuestIntroduction(this.deps.store),
    ]);
  }

  async runRefresh(args: RefreshRequest): Promise<void> {
    const { token, force } = args;
    if (!force && this.deps.lastSyncedTokenRef.current === token) return;
    this.deps.askAgain.forget();
    await this.refreshNow(args);
  }

  private async refreshNow(args: RefreshRequest): Promise<void> {
    const { token } = args;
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

  bindLocalAccountThenEnsure(): Promise<void> {
    return this.guest.bindThenIntroduce();
  }

  async becomeGuest(): Promise<void> {
    await Promise.all([this.guest.becomeNew(), this.session().clear()]);
  }

  async introduceGuest(): Promise<void> {
    if (this.deps.mintedIdRef.current !== null)
      await this.bindLocalAccountThenEnsure();
  }

  async handleSignedOut(args?: {
    readonly rotateAccount?: boolean;
    readonly endedElsewhere?: boolean;
  }): Promise<void> {
    const asked = this.deps.signOutIntentRef.current;
    this.deps.signOutIntentRef.current = false;
    if (args?.endedElsewhere && !(await this.finishUnshared(asked, true))) return;
    this.deps.lastSyncedTokenRef.current = null;
    if (this.deps.lastSyncedAtRef !== undefined) {
      this.deps.lastSyncedAtRef.current = null;
    }
    this.deps.pendingTokenRef.current = null;
    this.deps.signingInTokenRef.current = null;
    this.deps.askAgain.forget();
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
      await this.guest.replace();
      return;
    }
    await this.bindLocalAccountThenEnsure();
  }

  async countUnshared(): Promise<number> {
    const { unshared, current } = await this.pendingChanges(true);
    if (unshared === null || !current())
      throw new Error('Could not check for unsent changes');
    return unshared;
  }

  private signOutSession() {
    const { store } = this.deps;
    const accountId = readStoredAccountId(store);
    const session = this.session();
    const token = session.readToken();
    const wanted = this.wantedToken();
    const current = () =>
      readStoredAccountId(store) === accountId &&
      session.readToken() === token &&
      this.wantedToken() === wanted;
    return { accountId, current };
  }

  prepareConfirmation() {
    const { current } = this.signOutSession();
    const confirm = (discard: boolean) => {
      if (!current()) return false;
      this.deps.signOutIntentRef.confirmation = { current, discard };
      return true;
    };
    return Object.assign(confirm, { current });
  }

  private async pendingChanges(waitForSharing: boolean) {
    const { countUnshared, timers } = this.deps;
    const { accountId, current } = this.signOutSession();
    const read = async () => {
      if (accountId === null || !countUnshared || !current()) return null;
      try {
        const count = await beforeSignOutDeadline(timers, countUnshared(accountId));
        return count !== null && Number.isSafeInteger(count) && count >= 0
          ? count
          : null;
      } catch {
        return null;
      }
    };
    let unshared = await read();
    if (!waitForSharing && unshared === null) unshared = await read();
    const looks = waitForSharing ? SHARING_LOOKS : 0;
    for (let look = 0; look < looks; look++) {
      if (unshared === null || unshared === 0 || !current()) break;
      await new Promise<void>((resolve) => {
        timers.setTimeout(resolve, SHARING_LOOK_EVERY_MS);
      });
      unshared = await read();
    }
    return { accountId, current, unshared };
  }

  async forgetUnshared(): Promise<void> {
    if (await this.finishUnshared(true, false)) return;
    if (this.wantedToken() === null) return;
    this.deps.signOutIntentRef.current = false;
    throw new Error('The account changed during sign-out');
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
      await this.handleRefreshFailure(e, request);
    }
  }

  private async handleRefreshFailure(
    error: unknown,
    request: RefreshRequest
  ): Promise<void> {
    const wanted = this.wantedToken();
    if (wanted !== request.token) {
      this.discardStaleRefresh(wanted);
      return;
    }
    if (isUnauthorizedRefreshError(error)) {
      this.deps.log.warn('auth/refresh unauthorized; rotating to anon', {
        error: errorMessage(error),
      });
      triggerImmediateSessionRevalidation({ reason: 'auth_error_401' });
      await this.handleSignedOut({
        rotateAccount: true,
        endedElsewhere: this.session().readToken() === request.token,
      });
      return;
    }
    askAgainOrGiveUp(this.deps, {
      name: 'auth/refresh',
      error,
      question: () => this.again(request),
    });
  }

  private async finishUnshared(asked: boolean, sessionEnded: boolean): Promise<boolean> {
    const intent = this.deps.signOutIntentRef;
    const confirmation = asked ? intent.confirmation : undefined;
    intent.confirmation = undefined;
    if (confirmation && !confirmation.current()) return false;
    if (confirmation?.discard === false) return true;
    const { accountId, unshared, current } = await this.pendingChanges(asked);
    if (!current()) return false;
    const discard = unshared === null ? confirmation?.discard : unshared > 0;
    const failed = discard && !(await this.dropUnshared(accountId, current, confirmation?.discard === true));
    if (!current()) return false;
    if (failed && !sessionEnded) {
      intent.current = false;
      throw new DiscardFailed('Could not discard unsent changes');
    }
    if (!asked || failed) await this.leaveNotice(failed ? null : unshared, current);
    return current();
  }

  private async leaveNotice(unshared: number | null, current: () => boolean): Promise<void> {
    const { store, timers, log } = this.deps;
    try {
      await beforeSignOutDeadline(timers, recordSignedOutNotice(store, { unshared }));
    } catch (error) {
      log.warn('saving the signed-out notice failed', { error: errorMessage(error) });
      if (current()) store.setValue(SIGNED_OUT_NOTICE_KEY, JSON.stringify({ unshared }));
    }
  }

  private async dropUnshared(accountId: string | null, current: () => boolean, confirmed: boolean): Promise<boolean> {
    const { forgetUnshared, timers, log } = this.deps;
    if (accountId === null || !forgetUnshared) return false;
    const attempts = confirmed ? 2 : 1;
    for (let attempt = 0; attempt < attempts && current(); attempt++) {
      try {
        await beforeSignOutDeadline(timers, forgetUnshared(accountId));
        return true;
      } catch (error) {
        log.warn('forgetting unshared changes failed', { error: errorMessage(error) });
        // Never start another withdrawal while an earlier one could still run.
        if (error instanceof SignOutTimeout) break;
      }
    }
    return false;
  }

  private wantedToken(): string | null {
    return this.deps.signingInTokenRef.current ?? this.session().readToken();
  }

  private async refreshAccountId(token: string): Promise<string | null> {
    return await askWhileWanted({
      waitUntilAvailable: this.deps.waitUntilAvailable,
      isWanted: () => this.wantedToken() === token,
      ask: async () => {
        const { accountId } = await refreshAuth({
          apiUrl: this.deps.apiUrl,
          bearerToken: token,
          deviceId: this.deps.deviceId,
          fetchFn: this.deps.fetchFn,
          deviceSnapshot: collectDeviceSnapshot(),
        });
        return accountId;
      },
    });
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
}
