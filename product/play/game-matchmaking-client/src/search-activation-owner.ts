import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import { webTabLocks } from '@platform/browser-client/web-tab-locks';
import { createInMemoryTabLocks } from '@platform/browser-shared/in-memory-tab-locks';
import type { Keyword } from '@platform/keyword-shared/keyword';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';

const inProcess = createInMemoryTabLocks();

type Lifecycle = Pick<AppLifecycle, 'subscribe'>;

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
    check() {
      if (life.signal.aborted) throw new Error('Search interrupted.');
    },
  };
}

export type SearchOwner = ReturnType<typeof ownership>;

export function createSearchSlotClaims() {
  const returning = new Map<Keyword, Promise<void>>();
  return async function tryClaim(
    key: Keyword,
    lifecycle?: Lifecycle,
    signal?: AbortSignal
  ) {
    const prior = returning.get(key);
    if (prior) await prior;
    const answer = Promise.withResolvers<SearchOwner | undefined>();
    const locks = webTabLocks() ?? inProcess;
    const held: Promise<void> = locks.hold(
      key,
      { ifAvailable: true },
      (mine) => {
        if (!mine) return answer.resolve(undefined);
        const owner = ownership(lifecycle, signal);
        void owner.released.then(() => {
          returning.set(key, held);
        });
        answer.resolve(owner);
        return owner.released;
      }
    );
    void held
      .finally(() => {
        if (returning.get(key) === held) returning.delete(key);
      })
      .catch(answer.reject);
    return answer.promise;
  };
}
