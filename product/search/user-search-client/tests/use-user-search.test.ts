import { expect, test } from 'bun:test';
import { markWritten } from '@product/moderation-shared/user-written';
import { createUserSearchState } from '@product/user-search-client/use-user-search';
import type { UserSearchResult } from '@product/user-search-shared/user-search-types';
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
      onRetry: () => Promise.resolve((refreshed += 1)),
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

test('a new query hides results and notices from the previous search during debounce', () => {
  const [query, setQuery] = createSignal('jo');
  const { state, dispose } = createRoot((dispose) => ({
    state: createUserSearchState({
      query,
      debouncedQuery: () => 'jo',
      canSearch: () => true,
      localLoading: () => false,
      results: () => [
        {
          userId: 'j',
          username: markWritten('username', 'jo'),
          avatarConfig: null,
        },
      ],
      awaitingSync: () => true,
      rateLimited: () => true,
      online: () => true,
      lastError: () => null,
      onRetry: () => Promise.resolve(),
    }),
    dispose,
  }));
  try {
    expect(state.results).toHaveLength(1);
    expect(state.rateLimited).toBe(true);
    setQuery('sam');
    flush();
    expect(state.searching).toBe(true);
    expect(state.results).toHaveLength(0);
    expect(state.rateLimited).toBe(false);
    setQuery(' jo ');
    flush();
    expect(state.results).toHaveLength(1);
  } finally {
    dispose();
  }
});
