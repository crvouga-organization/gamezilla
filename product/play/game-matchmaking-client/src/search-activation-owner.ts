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
    life.abort();
    unsubscribe?.();
    released.resolve();
  };
  const unsubscribe = lifecycle?.subscribe((event) => {
    if (event === 'offline' || event === 'background') release();
  });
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

// The row survives a crash. Its owner's non-queued lock does not. Another
// tab can check or decline the slot even while a server reply is outstanding.
export function trySearchOwner(
  key: Keyword,
  lifecycle?: Lifecycle,
  signal?: AbortSignal
) {
  const answer = Promise.withResolvers<SearchOwner | undefined>();
  const locks = webTabLocks() ?? inProcess;
  const held = locks.hold(key, { ifAvailable: true }, (mine) => {
    if (!mine) return answer.resolve(undefined);
    const owner = ownership(lifecycle, signal);
    answer.resolve(owner);
    return owner.released;
  });
  void held.catch(answer.reject);
  return answer.promise;
}
