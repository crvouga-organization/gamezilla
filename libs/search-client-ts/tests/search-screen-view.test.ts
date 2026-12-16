import { expect, test } from 'bun:test';
import { resolveSearchPhaseState } from '@libs/search-client-ts/search-screen-view';

test('resolves online search failure to failed phase and wires retry callback', () => {
  let retried = 0;
  const state = resolveSearchPhaseState({
    search: {
      searching: false,
      needsConnection: false,
      failed: true,
      results: [],
      retry: () => {
        retried += 1;
      },
    },
  });

  expect(state.phase).toBe('failed');
  state.onRetry?.();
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
      retry: () => {
        fallbackCalls += 1;
      },
    },
    onRetry: () => {
      explicitCalls += 1;
    },
  });

  expect(state.phase).toBe('needs-connection');
  state.onRetry?.();
  expect(explicitCalls).toBe(1);
  expect(fallbackCalls).toBe(0);
});
