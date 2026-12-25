import { afterEach, expect, test } from 'bun:test';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@libs/auth-shared-ts/auth-storage-keys';
import { usePuzzleInteractions } from '@libs/game-puzzle-client-ts/puzzle-play-queries';
import { hasPendingPlay } from '@libs/game-puzzle-shared-ts/derive';
import { CHESS_PUZZLE_INTERACTION_LIMIT } from '@libs/game-puzzle-shared-ts/interactions-query';
import { SecureStorageStoreProvider } from '@pkgs/secure-storage-root-client-ts/solid';
import { createInMemorySecureStorage } from '@pkgs/secure-storage-root-shared-ts/impl-memory';
import { createSecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import { cleanup, render } from '@solidjs/testing-library';
import { slowLocalEngine } from './slow-local-engine';

afterEach(cleanup);

const owner = '22222222-2222-4222-8222-222222222222';
const puzzle = 'puzzle-game/one';

function interaction(id: string, kind: string, order: number) {
  return {
    id,
    owner_id: owner,
    puzzle_id: puzzle,
    kind,
    solve_idx: 0,
    uci: null,
    correct: null,
    puzzle_rating: 1200,
    at: '2026-10-05T10:00:00.000Z',
    activity_order: order,
    deleted_at: null,
  };
}

function readAttempt(rows: ReturnType<typeof interaction>[]) {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  store.setValue(LAST_LOCAL_ACCOUNT_ID_KEY, owner);
  const local = slowLocalEngine({ chess_puzzle_interactions: rows });
  let read: ReturnType<typeof usePuzzleInteractions> | undefined;
  function Probe() {
    read = usePuzzleInteractions(() => puzzle);
    return null;
  }
  render(() => (
    <SecureStorageStoreProvider value={store}>
      <local.Provider>
        <Probe />
      </local.Provider>
    </SecureStorageStoreProvider>
  ));
  local.answer();
  expect(read?.ready()).toBe(true);
  return read?.rows() ?? [];
}

test('a solve in the starting millisecond closes the attempt even if its ID sorts first', () => {
  const rows = readAttempt([
    interaction('a', 'solved', 2),
    interaction('z', 'started', 1),
  ]);
  expect(hasPendingPlay(rows, puzzle)).toBe(false);
});

test('an immediate replay starts a fresh pending attempt after the solve', () => {
  const rows = readAttempt([
    interaction('a', 'started', 3),
    interaction('c', 'solved', 2),
    interaction('b', 'started', 1),
  ]);
  expect(rows.map((row) => row.kind)).toEqual(['started', 'solved', 'started']);
  expect(hasPendingPlay(rows, puzzle)).toBe(true);
});

test('a long history retains the latest attempt in play order', () => {
  const limit = CHESS_PUZZLE_INTERACTION_LIMIT;
  const rows = readAttempt([
    ...Array.from({ length: limit }, (_, i) =>
      interaction(String(i), 'moved', i + 1)
    ),
    interaction('z', 'started', limit + 1),
  ]);
  expect(rows).toHaveLength(limit);
  expect(rows[0]?.activityOrder).toBe(2);
  expect(rows.at(-1)?.kind).toBe('started');
  expect(hasPendingPlay(rows, puzzle)).toBe(true);
});
