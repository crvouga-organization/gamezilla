import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { PuzzleFeedContext } from '@product/game-puzzle-client/puzzle-feed-context';
import { PuzzleGameProvider } from '@product/game-puzzle-client/puzzle-feed-game-context';
import { useNextPuzzleId } from '@product/game-puzzle-client/use-next-puzzle-id';
import {
  DEFAULT_PUZZLE_FEED_CONFIG,
  type PuzzleFeedConfig,
} from '@product/game-puzzle-shared/puzzle-feed-config';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { PUZZLE_NAMESPACE, PUZZLE_TURN_GAMES } from '../../puzzle-turn-games';
import { slowLocalEngine } from '../../slow-local-engine';

afterEach(cleanup);

const ME = '22222222-2222-4222-8222-222222222222';
const NEAR = [100, 110, 120, 130, 140, 160, 170, 180, 190, 200];
const FAR = [0, 5, 10, 290, 295];
const puzzleId = (n: number) =>
  `${PUZZLE_NAMESPACE}p${String(n).padStart(4, '0')}`;

function puzzles(themed: readonly number[]) {
  return Array.from({ length: 600 }, (_, n) => ({
    id: puzzleId(n),
    rating: 1350 + (n % 300),
    popularity: 90,
    nb_plays: 300,
    themes: themed.includes(n) ? '["fork"]' : '[]',
    opening_tags: '[]',
    namespace: PUZZLE_NAMESPACE,
    deleted_at: null,
  }));
}

function failures(failed: readonly number[]) {
  const tries = [
    { owner: 'someone-else', n: 1 },
    ...failed.map((n) => ({ owner: ME, n })),
  ];
  return tries.map(({ owner, n }, order) => ({
    id: `try-${String(order)}`,
    owner_id: owner,
    puzzle_id: puzzleId(n),
    kind: 'failed',
    at: '2026-01-01',
    activity_order: order + 1,
    deleted_at: null,
  }));
}

type Played = {
  readonly failed: readonly number[];
  readonly themed: readonly number[];
};

function savedPuzzles(rows: Played) {
  return slowLocalEngine({
    chess_puzzles: puzzles(rows.themed),
    chess_puzzle_interactions: failures(rows.failed),
    chess_puzzle_profiles: [
      { id: 'x', owner_id: 'x', rating: 1500, rating_deviation: 80 },
    ].map((row) => ({ ...row, deleted_at: null })),
    chess_puzzle_rating_events: [
      { id: 'x', owner_id: 'x', puzzle_id: 'x', deleted_at: null },
    ],
  });
}

function nextPuzzleFeed(config: PuzzleFeedConfig, rows: Played) {
  const local = savedPuzzles(rows);
  const store = createSecureStorageStore(createInMemorySecureStorage());
  store.setValue(LAST_LOCAL_ACCOUNT_ID_KEY, ME);
  const [current, setCurrent] = createSignal<string | null>(null);
  const [turn, setTurn] = createSignal(1);
  let next: ReturnType<typeof useNextPuzzleId> | undefined;
  function Feed() {
    next = useNextPuzzleId({
      currentPuzzleId: current,
      seed: () => `${ME}-${String(turn())}`,
      poolReady: () => true,
    });
    return null;
  }
  const feed = {
    config: () => config,
    setConfig: () => undefined,
    poolReady: () => true,
    configReady: () => true,
  };
  renderWithI18n(() => (
    <SecureStorageStoreProvider value={store}>
      <TurnGamesProvider rules={PUZZLE_TURN_GAMES} presentations={[]}>
        <local.Provider>
          <PuzzleGameProvider
            gameId="puzzle-game"
            client={{ Board: () => null }}
          >
            <PuzzleFeedContext.Provider value={feed}>
              <Feed />
            </PuzzleFeedContext.Provider>
          </PuzzleGameProvider>
        </local.Provider>
      </TurnGamesProvider>
    </SecureStorageStoreProvider>
  ));
  local.answer();
  return () => {
    const id = next?.puzzleId() ?? null;
    setCurrent(id);
    setTurn((n) => n + 1);
    flush();
    return id;
  };
}

function served(press: () => string | null): string[] {
  const ids = Array.from({ length: 120 }, press);
  return [...new Set(ids)].map(String).sort();
}

// regression: puzzle-feed-repeats-two-puzzles
test.each([
  { name: 'Failed', filter: 'failed', failed: NEAR, themed: [] },
  { name: 'Seen', filter: 'seen', failed: NEAR, themed: [] },
] as const)('the $name feed goes through every puzzle that matches', (row) => {
  const press = nextPuzzleFeed(
    { ...DEFAULT_PUZZLE_FEED_CONFIG, historyFilter: row.filter },
    row
  );
  expect(served(press)).toEqual(NEAR.map(puzzleId));
});

test('a theme with few puzzles goes through all of them', () => {
  const press = nextPuzzleFeed(
    { ...DEFAULT_PUZZLE_FEED_CONFIG, historyFilter: 'any', themes: ['fork'] },
    { failed: [], themed: NEAR }
  );
  expect(served(press)).toEqual(NEAR.map(puzzleId));
});

test('failed puzzles far from the rating are all served too', () => {
  const press = nextPuzzleFeed(
    { ...DEFAULT_PUZZLE_FEED_CONFIG, historyFilter: 'failed' },
    { failed: FAR, themed: [] }
  );
  expect(served(press)).toEqual(FAR.map(puzzleId));
});
