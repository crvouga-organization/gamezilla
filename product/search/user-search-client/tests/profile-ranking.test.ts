import { expect, test } from 'bun:test';
import { createAppModeration } from '@product/moderation-shared/policy';
import { markWritten } from '@product/moderation-shared/user-written';
import { createRoot, createSignal, flush } from 'solid-js';
import { useRankedProfiles } from '../src/use-ranked-profiles';

const rows = Array.from({ length: 200 }, (_, i) => ({
  id: 'user-' + i,
  username: markWritten('username', 'player_' + i),
  avatar_config: 'portrait-' + i,
}));
const policy = createAppModeration([
  { kind: 'username', name: 'player_10', sinceMs: 1 },
]);

test('the picker replaces the current ranking when rows, typed text or team rules change', () => {
  const [query, change] = createSignal('');
  const [rules, update] = createSignal(createAppModeration([]));
  const [list, replace] = createSignal(rows.slice(0, 10));
  const { ranked, dispose } = createRoot((dispose) => ({
    ranked: useRankedProfiles(list, query, rules, 20),
    dispose,
  }));
  try {
    flush();
    expect(ranked.profiles()).toHaveLength(10);
    replace(rows);
    change('player_10');
    flush();
    expect(ranked.profiles()[0]?.userId).toBe('user-10');
    update(policy);
    flush();
    expect(ranked.profiles()).toHaveLength(20);
    expect(ranked.profiles().some((row) => row.userId === 'user-10')).toBe(
      false
    );
    replace(rows.slice(0, 5));
    flush();
    expect(
      ranked
        .profiles()
        .every((row) =>
          rows.slice(0, 5).some((person) => person.id === row.userId)
        )
    ).toBe(true);
    expect(ranked.isLoading()).toBe(false);
  } finally {
    dispose();
  }
});
