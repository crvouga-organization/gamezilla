import type { Timers } from '@platform/clock-shared/types';
import { SIGNED_OUT_NOTICE_KEY } from '@product/auth-shared/auth-storage-keys';
import { recordSignedOutNotice } from '@product/auth-shared/signed-out-notice';
import { errorMessage } from './ask-again';
import type { AuthBridgeRefreshDeps } from './auth-bridge-refresh';

type Storage = Pick<
  AuthBridgeRefreshDeps,
  | 'timers'
  | 'store'
  | 'log'
  | 'countUnshared'
  | 'reviewUnshared'
  | 'forgetUnshared'
  | 'signOutIntentRef'
>;
type Owner = {
  readonly accountId: string | null;
  readonly current: () => boolean;
  readonly sameSession: () => boolean;
};
type Exit = 'local' | 'everywhere' | 'revoked';

const SHARING_LOOKS = 10;
const SHARING_LOOK_EVERY_MS = 150;
const LOCAL_OPERATION_MS = 5_000;
const TIMED_OUT = Symbol('storage timed out');

export class DiscardFailed extends Error {}

async function beforeSignOutDeadline<T>(
  timers: Timers,
  work: Promise<T>,
  cancellation?: AbortController
) {
  const timeout = Promise.withResolvers<typeof TIMED_OUT>();
  const timer = timers.setTimeout(() => {
    timeout.resolve(TIMED_OUT);
    cancellation?.abort();
  }, LOCAL_OPERATION_MS);
  try {
    return await Promise.race([work, timeout.promise]);
  } finally {
    timers.clearTimeout(timer);
  }
}

export function prepareSignOut(
  storage: Storage,
  { current, sameSession, accountId }: Owner,
  count: () => Promise<number>
) {
  const { reviewUnshared, timers, signOutIntentRef } = storage;
  let forgetUnshared: Storage['forgetUnshared'];
  const read = async () => {
    forgetUnshared = undefined;
    const n = await count();
    if (n > 0 && reviewUnshared) {
      if (!accountId || !current()) throw new Error('Sign-in changed');
      const reviewed = await beforeSignOutDeadline(
        timers,
        reviewUnshared(accountId)
      );
      if (reviewed === TIMED_OUT)
        throw new Error('Could not review unsent changes');
      forgetUnshared = reviewed;
    }
    return n;
  };
  const confirm = (discard: boolean) => {
    if (!current() || (discard && reviewUnshared && !forgetUnshared))
      return false;
    signOutIntentRef.confirmation = {
      current,
      sameSession,
      discard,
      forgetUnshared,
    };
    return true;
  };
  return Object.assign(confirm, { current, read });
}

function unsharedCounter(
  { timers, countUnshared }: Storage,
  { accountId, current }: Owner
): (() => Promise<number | null>) | null {
  if (!accountId || !countUnshared) return null;
  return async () => {
    if (!current()) return null;
    try {
      const n = await beforeSignOutDeadline(timers, countUnshared(accountId));
      return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
        ? n
        : null;
    } catch {
      return null;
    }
  };
}

async function pendingChanges(storage: Storage, owner: Owner) {
  const read = unsharedCounter(storage, owner);
  if (read === null) return null;
  return (await read()) ?? read();
}

export async function pendingChangesOnceShared(storage: Storage, owner: Owner) {
  const read = unsharedCounter(storage, owner);
  if (read === null) return null;
  let count = await read();
  for (let look = 0; look < SHARING_LOOKS; look++) {
    if (count === null || count === 0 || !owner.current()) break;
    await new Promise<void>((resolve) => {
      storage.timers.setTimeout(resolve, SHARING_LOOK_EVERY_MS);
    });
    count = await read();
  }
  return count;
}

async function leaveNotice(
  { store, timers, log }: Storage,
  owner: Owner,
  unshared: number | null
): Promise<void> {
  try {
    const saved = await beforeSignOutDeadline(
      timers,
      recordSignedOutNotice(store, { unshared })
    );
    if (saved !== TIMED_OUT) return;
  } catch (error) {
    log.warn('saving the signed-out notice failed', {
      error: errorMessage(error),
    });
  }
  if (owner.sameSession())
    store.setValue(SIGNED_OUT_NOTICE_KEY, JSON.stringify({ unshared }));
}

async function withdraw(
  { forgetUnshared, timers, log }: Storage,
  owner: Owner,
  count: number | null,
  confirmed: boolean
): Promise<'unneeded' | 'withdrawn' | 'failed'> {
  const shouldWithdraw = count === null ? confirmed : count > 0;
  if (!shouldWithdraw) return 'unneeded';
  if (!owner.accountId || !forgetUnshared) return 'failed';
  const attempts = confirmed ? 2 : 1;
  for (let attempt = 0; attempt < attempts && owner.current(); attempt++) {
    try {
      const cancellation = new AbortController();
      const result = await beforeSignOutDeadline(
        timers,
        forgetUnshared(owner.accountId, cancellation.signal),
        cancellation
      );
      return result === TIMED_OUT ? 'failed' : 'withdrawn';
    } catch (error) {
      log.warn('forgetting unshared changes failed', {
        error: errorMessage(error),
      });
    }
  }
  return 'failed';
}

export async function finishSignOutChanges(
  storage: Storage,
  owner: Owner,
  exit: Exit
): Promise<boolean> {
  const intent = storage.signOutIntentRef;
  const confirmation = exit === 'revoked' ? undefined : intent.confirmation;
  intent.confirmation = undefined;
  if (confirmation) {
    if (!confirmation.current()) {
      if (exit !== 'everywhere' || !confirmation.sameSession?.()) return false;
      await leaveNotice(storage, owner, null);
      return owner.sameSession();
    }
    if (!confirmation.discard) return true;
  }
  const reviewed = confirmation?.forgetUnshared;
  return settleWithdrawal(
    reviewed ? { ...storage, forgetUnshared: reviewed } : storage,
    owner,
    exit,
    confirmation !== undefined
  );
}

async function settleWithdrawal(
  storage: Storage,
  owner: Owner,
  exit: Exit,
  confirmed: boolean
): Promise<boolean> {
  const count =
    exit === 'revoked'
      ? await pendingChanges(storage, owner)
      : await pendingChangesOnceShared(storage, owner);
  if (!owner.sameSession()) return false;
  const outcome = owner.current()
    ? await withdraw(storage, owner, count, confirmed)
    : 'failed';
  if (!owner.sameSession()) return false;
  if (outcome === 'failed' || !owner.current()) {
    if (exit === 'local') {
      storage.signOutIntentRef.current = false;
      throw new DiscardFailed('Could not discard unsent changes');
    }
    await leaveNotice(storage, owner, null);
  } else if (exit === 'revoked') {
    await leaveNotice(storage, owner, count);
  }
  return owner.sameSession();
}
