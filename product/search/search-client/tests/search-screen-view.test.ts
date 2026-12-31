import { expect, test } from 'bun:test';
import { resolveSearchPhaseState } from '@product/search-client/search-screen-view';

test('resolves online search failure to failed phase and wires retry callback', () => {
  let retried = 0;
  const state = resolveSearchPhaseState({
    search: {
      searching: false,
      needsConnection: false,
      failed: true,
      results: [],
      retry: () => Promise.resolve((retried += 1)),
    },
  });

  expect(state.phase).toBe('failed');
  void state.onRetry?.();
  expect(retried).toBe(1);
});

test('prefers explicit onRetry over search.retry fallback and keeps offline in needs-connection', () => {
  let explicitCalls = 0;
  let fallbackCalls = 0;
  const state = resolveSearchPhaseState({
    search: {
      searching: false,
      needsConnection: true,
      failed: true,
      results: [],
      retry: () => Promise.resolve((fallbackCalls += 1)),
    },
    onRetry: () => Promise.resolve((explicitCalls += 1)),
  });

  expect(state.phase).toBe('needs-connection');
  void state.onRetry?.();
  expect(explicitCalls).toBe(1);
  expect(fallbackCalls).toBe(0);
});
