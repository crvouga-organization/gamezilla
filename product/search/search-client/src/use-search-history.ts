import {
  asKeyword,
  isNamespacedKeyword,
} from '@platform/keyword-shared/keyword';
import { createConfirmedKvState } from '@platform/kv-client/confirmed-state';
import { jsonKvCodec } from '@platform/kv-shared/kv-state-codec';
import { SEARCH_HISTORY_LIMIT } from '@product/search-shared/search-types';
import { createContext, createSignal, useContext } from 'solid-js';

export const SearchHistoryOwner = createContext<string | null>(null);
const SEARCH_HISTORY_VALUE_ATTR = asKeyword('search/value');

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((entry) => typeof entry === 'string')
  );
}

const SEARCH_HISTORY_CODEC = jsonKvCodec(
  SEARCH_HISTORY_VALUE_ATTR,
  isStringArray
);

export type HistoryStatus =
  | 'clearing'
  | 'clearFailed'
  | 'readFailed'
  | 'saveFailed';

function withRecent(previous: string[], query: string) {
  const next = previous.filter((entry) => entry !== query);
  next.unshift(query);
  return next.slice(0, SEARCH_HISTORY_LIMIT);
}

export function useSearchHistory() {
  const owner = useContext(SearchHistoryOwner);
  const key = owner && `search/history-${owner}`;
  const persist = isNamespacedKeyword(key);
  const saved = createConfirmedKvState<string[]>({
    key: persist ? key : asKeyword('search/history'),
    persist,
    default: [],
    codec: SEARCH_HISTORY_CODEC,
  });
  const [local, setLocal] = createSignal<string[]>([]);
  const [status, setStatus] = createSignal<HistoryStatus>();

  const touch = (query: string) => {
    const trimmed = query.trim();
    if (trimmed.length === 0) return;
    const add = (previous: string[]) => withRecent(previous, trimmed);
    if (!saved.available) {
      setLocal(add);
      return;
    }
    void saved.update(add).then((ok) => {
      setStatus((current) => {
        if (current === 'clearing' || current === 'clearFailed') return current;
        return ok ? undefined : 'saveFailed';
      });
    });
  };

  const clear = () => {
    if (status() === 'clearing') return;
    if (!saved.available) {
      setLocal([]);
      return;
    }
    setStatus('clearing');
    void saved
      .update([])
      .then((ok) => setStatus(ok ? undefined : 'clearFailed'));
  };

  return {
    get queries() {
      return saved.available ? saved.value() : local();
    },
    get status(): HistoryStatus | undefined {
      return status() ?? (saved.loadFailed() ? 'readFailed' : undefined);
    },
    touch,
    clear,
  };
}
