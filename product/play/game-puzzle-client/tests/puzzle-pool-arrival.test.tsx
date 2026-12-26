import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { PuzzleFeedContext } from '@product/game-puzzle-client/puzzle-feed-context';
import { PuzzleGameProvider } from '@product/game-puzzle-client/puzzle-feed-game-context';
import { useNextPuzzleId } from '@product/game-puzzle-client/use-next-puzzle-id';
import { resolvePuzzlePickState } from '@product/game-puzzle-shared/pick-state';
import { DEFAULT_PUZZLE_FEED_CONFIG } from '@product/game-puzzle-shared/puzzle-feed-config';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { PUZZLE_NAMESPACE, PUZZLE_TURN_GAMES } from './puzzle-turn-games';
import { arrivingPoolEngine } from './slow-local-engine';

afterEach(cleanup);

function renderPick() {
  const local = arrivingPoolEngine();
  const store = createSecureStorageStore(createInMemorySecureStorage());
  store.setValue(
    LAST_LOCAL_ACCOUNT_ID_KEY,
    '22222222-2222-4222-8222-222222222222'
  );
  const [poolReady, setPoolReady] = createSignal(false);
  let next: ReturnType<typeof useNextPuzzleId> | undefined;
  function Probe() {
    next = useNextPuzzleId({
      currentPuzzleId: () => null,
      seed: () => 'guest-0',
      poolReady,
    });
    return null;
  }
  renderWithI18n(() => (
    <SecureStorageStoreProvider value={store}>
      <TurnGamesProvider rules={PUZZLE_TURN_GAMES} presentations={[]}>
        <local.Provider>
          <PuzzleGameProvider
            gameId="puzzle-game"
            client={{ Board: () => null }}
          >
            <PuzzleFeedContext.Provider
              value={{
                config: () => DEFAULT_PUZZLE_FEED_CONFIG,
                setConfig: () => undefined,
                poolReady,
                configReady: () => true,
              }}
            >
              <Probe />
            </PuzzleFeedContext.Provider>
          </PuzzleGameProvider>
        </local.Provider>
      </TurnGamesProvider>
    </SecureStorageStoreProvider>
  ));
  const pickState = () =>
    resolvePuzzlePickState({
      nextPuzzleId: next?.puzzleId() ?? null,
      loading: next?.loading() ?? true,
      localPuzzleTotal: next?.localPuzzleTotal() ?? 0,
      online: true,
      limitReached: false,
    });
  const arrivePool = (): void => {
    setPoolReady(true);
    flush();
  };
  return {
    local,
    arrivePool,
    pickState,
    puzzleId: () => next?.puzzleId() ?? null,
  };
}

// regression: puzzle-quick-play-dropped-while-pool-arrived
test('a pool that just arrived is still loading, never empty, until a read made after it answers', () => {
  const pick = renderPick();
  pick.local.answer();
  expect(pick.pickState()).toBe('loading');

  pick.local.arrive();
  pick.arrivePool();
  expect(pick.pickState()).toBe('loading');

  pick.local.answer();
  expect(pick.pickState()).toBe('ready');
  expect(pick.puzzleId()).toBe(`${PUZZLE_NAMESPACE}p1`);
});

test('a pool that arrives with no puzzles is empty once the reads catch up', () => {
  const pick = renderPick();
  pick.local.answer();
  pick.arrivePool();
  pick.local.answer();
  expect(pick.pickState()).toBe('empty');
});

test('a puzzle already on the device stays ready while the pool arrives', () => {
  const pick = renderPick();
  pick.local.arrive();
  pick.local.answer();
  expect(pick.pickState()).toBe('ready');

  pick.arrivePool();
  expect(pick.pickState()).toBe('ready');
});
