import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { PuzzleFeedContext } from '@product/game-puzzle-client/puzzle-feed-context';
import { PuzzleGameProvider } from '@product/game-puzzle-client/puzzle-feed-game-context';
import { usePuzzlePlacement } from '@product/game-puzzle-client/use-puzzle-placement';
import {
  DEFAULT_PUZZLE_FEED_CONFIG,
  type PuzzleFeedConfig,
} from '@product/game-puzzle-shared/puzzle-feed-config';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { PUZZLE_NAMESPACE, PUZZLE_TURN_GAMES } from './puzzle-turn-games';
import { slowLocalEngine } from './slow-local-engine';

afterEach(cleanup);

const ME = '22222222-2222-4222-8222-222222222222';
const FAILED = `${PUZZLE_NAMESPACE}failed`;

function localPuzzles() {
  const puzzle = {
    rating: 1500,
    popularity: 90,
    nb_plays: 300,
    themes: '[]',
    opening_tags: '[]',
    namespace: PUZZLE_NAMESPACE,
    deleted_at: null,
  };
  return slowLocalEngine({
    chess_puzzles: [
      { id: FAILED, ...puzzle },
      { id: `${PUZZLE_NAMESPACE}unseen`, ...puzzle },
    ],
    chess_puzzle_interactions: [
      {
        id: 'try',
        owner_id: ME,
        puzzle_id: FAILED,
        kind: 'failed',
        at: '2026-12-22',
        activity_order: 1,
        deleted_at: null,
      },
    ],
    chess_puzzle_profiles: [
      {
        id: 'x',
        owner_id: 'x',
        rating: 1500,
        rating_deviation: 80,
        deleted_at: null,
      },
    ],
    chess_puzzle_rating_events: [
      {
        id: 'x',
        owner_id: 'x',
        puzzle_id: 'x',
        puzzle_rating: 1500,
        outcome: 'solved',
        score_permille: 1000,
        rating_before: 1500,
        rating_after: 1500,
        rating_deviation_before: 80,
        rating_deviation_after: 80,
        at: '2026-12-22',
        activity_order: 1,
        deleted_at: null,
      },
    ],
  });
}

function onTheFailedPuzzle() {
  const local = localPuzzles();
  const store = createSecureStorageStore(createInMemorySecureStorage());
  store.setValue(LAST_LOCAL_ACCOUNT_ID_KEY, ME);
  const [room, setRoom] = createSignal<string | null>(FAILED);
  const [config, setConfig] = createSignal<PuzzleFeedConfig>(
    DEFAULT_PUZZLE_FEED_CONFIG
  );
  let placement: ReturnType<typeof usePuzzlePlacement> | undefined;
  function Board() {
    placement = usePuzzlePlacement({
      myId: () => ME,
      roomPuzzleId: room,
      roomReady: () => true,
      poolReady: () => true,
      canPick: () => true,
      gate: {
        isLoading: () => false,
        denial: () => null,
        dismiss: () => undefined,
        start: async () => true,
      },
      clearRoomPuzzle: () => setRoom(null),
    });
    return null;
  }
  const feed = {
    config,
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
              <Board />
            </PuzzleFeedContext.Provider>
          </PuzzleGameProvider>
        </local.Provider>
      </TurnGamesProvider>
    </SecureStorageStoreProvider>
  ));
  local.answer();
  if (placement === undefined) throw new Error('placement did not mount');
  return {
    placement,
    choose: (historyFilter: PuzzleFeedConfig['historyFilter']) => {
      setConfig((before) => ({ ...before, historyFilter }));
      flush();
    },
    clearRoom: () => setRoom(null),
  };
}

// regression: set-aside-failed-puzzle-denied
test('the one failed puzzle is offered again after leaving it on the board', async () => {
  const { placement, choose, clearRoom } = onTheFailedPuzzle();
  expect(placement.activePuzzleId()).toBe(FAILED);
  choose('failed');
  expect(placement.next.puzzleId()).toBeNull();

  placement.setAside('any-puzzle');
  flush();
  expect(placement.next.puzzleId()).toBe(FAILED);

  clearRoom();
  placement.onRequestNext();
  flush();
  await Promise.resolve();
  flush();
  expect(placement.activePuzzleId()).toBe(FAILED);
});
