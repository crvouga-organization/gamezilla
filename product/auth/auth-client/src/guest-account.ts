import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import type { HttpFetch } from '@platform/http-client-shared/types';
import type { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import {
  type ServerDemand,
  whenServerNeeded,
} from '@platform/sync-engine-snapshots-client/server-demand';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { ensureAnonAuth } from '@product/auth-shared/ensure-anon-auth-fetch';
import {
  finishGuestIntroduction,
  isUnmetGuest,
  keepGuestUnmet,
  onGuestIntroductionChange,
  startGuestIntroduction,
} from '@product/auth-shared/guest-introduction';
import { shouldBindAnonUserAfterEnsure } from '@product/auth-shared/resolve-client-identity';
import { SessionCapabilityStore } from '@product/auth-shared/session-capability';
import { isDeviceNew } from './use-device-id';

const MAX_RETRY_ATTEMPTS = Number.MAX_SAFE_INTEGER;

type GuestAccountLogger = {
  info: (msg: string, meta?: Record<string, unknown>) => void;
  warn: (msg: string, meta?: Record<string, unknown>) => void;
  error: (msg: string, meta?: Record<string, unknown>) => void;
};

export type GuestAccountDeps = {
  apiUrl: string;
  deviceId: string;
  fetchFn: HttpFetch;
  store: SecureStorageStore;
  log: GuestAccountLogger;
  createId: CreateId;
  serverDemand?: ServerDemand | undefined;
  waitUntilAvailable?: (signal?: AbortSignal | null) => Promise<void>;
};

type Introduction = {
  readonly localId: string;
  readonly adoptDifferentRemote: boolean;
};

type Introduced = {
  readonly accountId: string;
  readonly done: Promise<void>;
};

const introducedHere = new WeakMap<SecureStorageStore, Introduced>();

export function readStoredAccountId(store: SecureStorageStore): string | null {
  const value = store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY);
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export class GuestAccount {
  constructor(
    private readonly deps: GuestAccountDeps & {
      readonly wantedToken: () => string | null;
    }
  ) {}

  async bindThenIntroduce(): Promise<void> {
    if (this.isSignedIn()) return;
    const previous = readStoredAccountId(this.deps.store);
    const localId = previous ?? this.deps.createId();
    if (previous === null) {
      if (this.mayStayOnDevice())
        await keepGuestUnmet(this.deps.store, localId);
      await this.deps.store.write(LAST_LOCAL_ACCOUNT_ID_KEY, localId);
    }
    if (!(await this.staysUntilServerNeeded(localId))) return;
    await this.introduce({ localId, adoptDifferentRemote: previous === null });
  }

  async replace(): Promise<void> {
    const localId = this.deps.createId();
    await this.deps.store.write(LAST_LOCAL_ACCOUNT_ID_KEY, localId);
    await this.introduce({ localId, adoptDifferentRemote: true });
  }

  private isSignedIn(): boolean {
    return new SessionCapabilityStore(this.deps.store).readToken() !== null;
  }

  private mayStayOnDevice(): boolean {
    const { serverDemand, store, deviceId } = this.deps;
    return serverDemand?.isNeeded() === false && isDeviceNew(store, deviceId);
  }

  private async staysUntilServerNeeded(localId: string): Promise<boolean> {
    const { serverDemand: demand, store } = this.deps;
    if (demand === undefined || demand.isNeeded()) return true;
    const noticeOtherTab = (): void => {
      if (!isUnmetGuest(store, localId)) demand.need('known-guest');
    };
    const stop = onGuestIntroductionChange(store, noticeOtherTab);
    noticeOtherTab();
    await whenServerNeeded(demand);
    stop();
    return !this.isSignedIn() && readStoredAccountId(store) === localId;
  }

  private introduce(args: Introduction): Promise<void> {
    const { store } = this.deps;
    const earlier = introducedHere.get(store);
    if (earlier?.accountId === args.localId) return earlier.done;
    const introduced: Introduced = {
      accountId: args.localId,
      done: this.askServer(args).then((isKnown) => {
        if (!isKnown && introducedHere.get(store) === introduced)
          introducedHere.delete(store);
      }),
    };
    introducedHere.set(store, introduced);
    return introduced.done;
  }

  private async askServer(args: Introduction): Promise<boolean> {
    try {
      await startGuestIntroduction(this.deps.store, args.localId);
      const userId = await this.ensureWithRetries(args.localId);
      await finishGuestIntroduction(this.deps.store);
      await this.adopt(userId, args);
      return true;
    } catch (error) {
      if (!(error instanceof HttpNetworkError))
        this.deps.log.error('auth/anon/ensure failed', {
          error: error instanceof Error ? error.message : String(error),
        });
      return false;
    }
  }

  private async adopt(userId: string, args: Introduction): Promise<void> {
    if (!shouldBindAnonUserAfterEnsure(this.deps.wantedToken())) {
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
    await this.deps.store.write(LAST_LOCAL_ACCOUNT_ID_KEY, userId);
  }

  private async ensureWithRetries(userId: string): Promise<string> {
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
      } catch (error) {
        if (!(error instanceof HttpNetworkError)) throw error;
        if (this.deps.waitUntilAvailable === undefined) throw error;
        await this.deps.waitUntilAvailable();
      }
    }
    throw new Error('auth/anon/ensure exhausted its retry budget');
  }
}
