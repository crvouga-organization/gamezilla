import {
  asKeyword,
  isNamespacedKeyword,
} from '@platform/keyword-shared/keyword';
import { createKvState } from '@platform/kv-client/solid';
import { jsonKvCodec } from '@platform/kv-shared/kv-state-codec';
import { SEARCH_HISTORY_LIMIT } from '@product/search-shared/search-types';
import { createContext, useContext } from 'solid-js';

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

export function useSearchHistory() {
  const owner = useContext(SearchHistoryOwner);
  const key = owner && `search/history-${owner}`;
  const persist = isNamespacedKeyword(key);
  const [queries, setQueries] = createKvState<string[]>({
    key: persist ? key : asKeyword('search/history'),
    persist,
    default: [],
    codec: SEARCH_HISTORY_CODEC,
  });

  const touch = (query: string) => {
    const trimmed = query.trim();
    if (trimmed.length === 0) return;
    setQueries((prev) => {
      const next = prev.filter((entry) => entry !== trimmed);
      next.unshift(trimmed);
      return next.slice(0, SEARCH_HISTORY_LIMIT);
    });
  };

  const clear = () => {
    setQueries([]);
  };

  return {
    get queries() {
      return queries();
    },
    touch,
    clear,
  };
}
