import {
  HistoryStore,
  type HistoryStoreOptions,
} from '@platform/ui-shared/history-store';
import { createSignal } from 'solid-js';

export type RecentTasks = Pick<
  HistoryStore,
  'getSnapshot' | 'getIds' | 'subscribe' | 'touch'
> & {
  readonly ready: () => boolean;
};

export function recentTasks(
  kv: HistoryStoreOptions['kv'],
  storageKey: NonNullable<HistoryStoreOptions['storageKey']>
): RecentTasks {
  const recent = new HistoryStore({ kv, storageKey, limit: 8 });
  const [ready, setReady] = createSignal(false);
  void recent.hydrate().then(() => setReady(true));
  return Object.assign(recent, { ready });
}
