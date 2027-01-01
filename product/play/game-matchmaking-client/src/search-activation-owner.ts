import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import { webTabLocks } from '@platform/browser-client/web-tab-locks';
import { createInMemoryTabLocks } from '@platform/browser-shared/in-memory-tab-locks';
import type { TabLockOptions } from '@platform/browser-shared/tab-locks';
import type { useTimers } from '@platform/clock-client/solid';
import type { Keyword } from '@platform/keyword-shared/keyword';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';

const inProcess = createInMemoryTabLocks();
const PEER_WAIT_MS = 4_000;

type Lifecycle = Pick<AppLifecycle, 'subscribe'>;
export type SearchClaimTimers = Pick<
  ReturnType<typeof useTimers>,
  'setTimeout' | 'clearTimeout'
>;

function ownership(lifecycle?: Lifecycle, signal?: AbortSignal) {
  const life = new AbortController();
  const released = Promise.withResolvers<void>();
  const release = () => {
    if (life.signal.aborted) return;
    released.resolve();
    life.abort();
  };
  const unsubscribe = lifecycle?.subscribe((event) => {
    if (event === 'offline' || event === 'background') release();
  });
  if (unsubscribe) {
    if (life.signal.aborted) unsubscribe();
    else life.signal.addEventListener('abort', unsubscribe, { once: true });
  }
  const page = webPageLifecycle();
  const options = { signal: life.signal };
  page.onLeave(release, options);
  page.onFreeze(release, options);
  signal?.addEventListener('abort', release, options);
  if (signal?.aborted) release();
  return {
    release,
    released: released.promise,
    signal: life.signal,
    check() {
      if (life.signal.aborted) throw new Error('Search interrupted.');
    },
  };
}

export type SearchOwner = ReturnType<typeof ownership>;

async function waitForPeer(
  owner: SearchOwner,
  timers: SearchClaimTimers,
  request: (options: TabLockOptions) => Promise<boolean>
) {
  const deadline = timers.setTimeout(owner.release, PEER_WAIT_MS);
  try {
    const granted = await request({ signal: owner.signal });
    return granted && !owner.signal.aborted;
  } catch (error) {
    if (owner.signal.aborted) return false;
    throw error;
  } finally {
    timers.clearTimeout(deadline);
  }
}

export function createSearchSlotClaims() {
  const returning = new Map<Keyword, Promise<void>>();
  return async function tryClaim(
    key: Keyword,
    lifecycle?: Lifecycle,
    signal?: AbortSignal,
    wait?: SearchClaimTimers
  ) {
    const prior = returning.get(key);
    if (prior) await prior;
    const locks = webTabLocks() ?? inProcess;
    const owner = ownership(lifecycle, signal);
    function request(options: TabLockOptions) {
      const answer = Promise.withResolvers<boolean>();
      const held: Promise<void> = locks.hold(key, options, (mine) => {
        if (!mine) return answer.resolve(false);
        void owner.released.then(() => {
          returning.set(key, held);
        });
        answer.resolve(true);
        return owner.released;
      });
      void held
        .finally(() => {
          if (returning.get(key) === held) returning.delete(key);
        })
        .catch(answer.reject);
      return answer.promise;
    }
    let claimed = false;
    try {
      claimed = await request({ ifAvailable: true });
      if (!claimed && wait) claimed = await waitForPeer(owner, wait, request);
      return claimed ? owner : undefined;
    } finally {
      if (!claimed) owner.release();
    }
  };
}
