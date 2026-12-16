import { expect, test } from 'bun:test';
import { createUserSearchState } from '@libs/user-search-client-ts/use-user-search';
import type { UserSearchResult } from '@libs/user-search-shared-ts/user-search-types';
import { createRoot, createSignal, flush } from 'solid-js';

const EMPTY_RESULTS: readonly UserSearchResult[] = [];

test('stops reporting searching when online sync fails and invokes retry callback', () => {
  const [lastError, setLastError] = createSignal<string | null>(null);
  const [online, setOnline] = createSignal(true);
  let refreshed = 0;

  const { state, dispose } = createRoot((disposeRoot) => ({
    state: createUserSearchState({
      query: () => 'jor',
      debouncedQuery: () => 'jor',
      canSearch: () => true,
      localLoading: () => false,
      results: () => EMPTY_RESULTS,
      awaitingSync: () => true,
      rateLimited: () => false,
      online,
      lastError,
      onRetry: () => {
        refreshed += 1;
      },
    }),
    dispose: disposeRoot,
  }));

  try {
    expect(state.searching).toBe(true);
    expect(state.failed).toBe(false);
    expect(state.needsConnection).toBe(false);

    setLastError('Server unreachable');
    flush();
    expect(state.failed).toBe(true);
    expect(state.searching).toBe(false);
    expect(state.needsConnection).toBe(false);

    setOnline(false);
    flush();
    expect(state.needsConnection).toBe(true);
    expect(state.searching).toBe(false);

    state.retry();
    expect(refreshed).toBe(1);
  } finally {
    dispose();
  }
});
