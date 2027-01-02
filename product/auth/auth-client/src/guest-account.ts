import { assert } from '@platform/assert-shared/singleton';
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
import type { AskAgain, AskingLog } from './ask-again';
import { askAgainOrGiveUp, askWhileWanted } from './ask-again';
import { isDeviceNew } from './use-device-id';

export type GuestAccountRefs = {
  readonly mintedIdRef: { current: string | null };
  readonly askingGuestRef: { current: string | null };
  readonly introducedGuestRef: { current: string | null };
  readonly askAgain: AskAgain;
};

export type GuestAccountDeps = GuestAccountRefs & {
  apiUrl: string;
  deviceId: string;
  fetchFn: HttpFetch;
  store: SecureStorageStore;
  log: AskingLog;
  createId: CreateId;
  serverDemand?: ServerDemand | undefined;
  waitUntilAvailable?: (signal?: AbortSignal | null) => Promise<void>;
};

export function readStoredAccountId(store: SecureStorageStore): string | null {
  const value = store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY);
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export class GuestAccount {
  private readonly again: (localId: string) => Promise<void>;

  constructor(
    private readonly deps: GuestAccountDeps,
    private readonly wantedToken: () => string | null
  ) {
    assert.defined(deps.askAgain, 'a lost question about a guest is repeated');
    this.again = (localId) => this.introduce(localId);
  }

  async bindThenIntroduce(): Promise<void> {
    if (this.isSignedIn()) return;
    const localId =
      readStoredAccountId(this.deps.store) ?? (await this.becomeNew());
    if (!(await this.staysUntilServerNeeded(localId))) return;
    this.deps.askAgain.forget();
    await this.introduce(localId);
  }

  async becomeNew(): Promise<string> {
    const { store, mintedIdRef, createId } = this.deps;
    const here = readStoredAccountId(store);
    if (here !== null && here === mintedIdRef.current) return here;
    const localId = createId();
    mintedIdRef.current = localId;
    if (this.mayStayOnDevice()) await keepGuestUnmet(store, localId);
    await this.keepAccountId(localId);
    return localId;
  }

  /**
   * A full device refuses the new id but still holds the account that left.
   * Removing that id always fits, so the next start cannot take it for a guest.
   */
  private async keepAccountId(localId: string): Promise<void> {
    const { store } = this.deps;
    try {
      await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, localId);
    } catch (error) {
      if (readStoredAccountId(store) === null)
        await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, null);
      throw error;
    }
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

  async introduce(localId: string): Promise<void> {
    const { askingGuestRef: asking, introducedGuestRef: introduced } =
      this.deps;
    if (asking.current === localId || introduced.current === localId) return;
    asking.current = localId;
    await this.askAbout(localId);
    if (asking.current === localId) asking.current = null;
  }

  private async askAbout(localId: string): Promise<void> {
    const { askAgain, log, store } = this.deps;
    try {
      await startGuestIntroduction(store, localId);
      const userId = await this.askWhichGuest(localId);
      if (userId === null || !this.isStillHere(localId)) {
        log.info('anon ensure discarded; somebody else is here');
        return;
      }
      askAgain.forget();
      await finishGuestIntroduction(store);
      await this.settle(localId, userId);
    } catch (error) {
      if (!this.isStillHere(localId)) return;
      askAgainOrGiveUp(this.deps, {
        name: 'auth/anon/ensure',
        error,
        question: () => this.again(localId),
      });
    }
  }

  private isStillHere(localId: string): boolean {
    return (
      shouldBindAnonUserAfterEnsure(this.wantedToken()) &&
      readStoredAccountId(this.deps.store) === localId
    );
  }

  private async settle(localId: string, userId: string): Promise<void> {
    const { introducedGuestRef, log, mintedIdRef, store } = this.deps;
    const isNew = mintedIdRef.current === localId;
    mintedIdRef.current = null;
    introducedGuestRef.current = userId;
    if (userId === localId) return;
    if (!isNew) {
      log.warn('anon ensure adopted server account id', { localId, userId });
    }
    await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, userId);
  }

  private async askWhichGuest(localId: string): Promise<string | null> {
    await this.deps.waitUntilAvailable?.();
    if (!this.isStillHere(localId)) return null;
    return await askWhileWanted({
      waitUntilAvailable: this.deps.waitUntilAvailable,
      isWanted: () => this.isStillHere(localId),
      ask: async () => {
        const { userId } = await ensureAnonAuth({
          apiUrl: this.deps.apiUrl,
          deviceId: this.deps.deviceId,
          fetchFn: this.deps.fetchFn,
          forceNew: false,
          userId: localId,
        });
        return userId;
      },
    });
  }
}
