import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import {
  type OnlineNowEntry,
  onlineNow,
} from '@product/observatory-shared/online-now-query';
import { type Accessor, createMemo } from 'solid-js';
import { type OnlineNowGlance, tallyOnlineNow } from './live-labels';
import { observedRead } from './observed-read';

export type OnlineNowRead = {
  readonly entries: Accessor<readonly OnlineNowEntry[] | undefined>;
  readonly loading: Accessor<boolean>;
  readonly failed: Accessor<boolean>;
  readonly asOfMs: Accessor<number | undefined>;
  readonly retry: () => Promise<unknown>;
};

export function useOnlineNow(): OnlineNowRead {
  const engine = useSyncEngine();
  const state = createQuery(onlineNow, () => ({}));
  const read = createMemo(() => observedRead(state()));
  return {
    entries: () => read().value?.entries,
    loading: () => read().loading,
    failed: () => read().failed,
    asOfMs: () => read().asOfMs,
    retry: () => engine.refreshQueries(),
  };
}

export function useOnlineNowGlance(): Accessor<OnlineNowGlance> {
  const list = useOnlineNow();
  return createMemo<OnlineNowGlance>(() => {
    if (list.failed()) return { state: 'failed' };
    const entries = list.entries();
    return entries === undefined
      ? { state: 'loading' }
      : { state: 'ready', tally: tallyOnlineNow(entries) };
  });
}
