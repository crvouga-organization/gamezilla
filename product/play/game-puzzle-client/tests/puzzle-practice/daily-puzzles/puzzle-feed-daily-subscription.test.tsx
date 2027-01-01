import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import {
  FIRST_DAILY_DAY,
  UTC_DAY_MS,
} from '@platform/turn-game-shared/daily-puzzles';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { useDailyPuzzleStanding } from '@product/game-puzzle-client/puzzle-feed-daily';
import { PuzzleGameProvider } from '@product/game-puzzle-client/puzzle-feed-game-context';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { PUZZLE_TURN_GAMES } from '../../puzzle-turn-games';
import { slowLocalEngine } from '../../slow-local-engine';

afterEach(cleanup);

const ME = '22222222-2222-4222-8222-222222222222';
const game = present(PUZZLE_TURN_GAMES.games[0], 'puzzle game');
const games = createTurnGames([
  {
    ...game,
    capabilities: {
      puzzles: {
        ...present(game.capabilities.puzzles, 'practice puzzles'),
        daily: [{ firstNumber: 1, puzzleIds: ['first', 'second', 'third'] }],
      },
    },
  },
]);

function openPractice() {
  const { clock, timers } = createHarnessClock({
    startMs: FIRST_DAILY_DAY * UTC_DAY_MS,
  });
  const store = createSecureStorageStore(createInMemorySecureStorage());
  store.setValue(LAST_LOCAL_ACCOUNT_ID_KEY, ME);
  const local = slowLocalEngine({
    puzzle_content_daily_results: [
      {
        owner_id: ME,
        game_id: game.rules.id,
        day: FIRST_DAILY_DAY,
        outcome: 'solved',
        stars: 2,
        duration_ms: 30_000,
        solved_at: new Date(clock.now()).toISOString(),
        deleted_at: null,
      },
    ],
  });
  const [id, setId] = createSignal<string | null>('practice');
  let standing: ReturnType<typeof useDailyPuzzleStanding> = () => null;
  function Player() {
    standing = useDailyPuzzleStanding(id);
    return null;
  }
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <SecureStorageStoreProvider value={store}>
        <TurnGamesProvider rules={games} presentations={[]}>
          <local.Provider>
            <PuzzleGameProvider
              gameId={game.rules.id}
              client={{ Board: () => null }}
            >
              <Player />
            </PuzzleGameProvider>
          </local.Provider>
        </TurnGamesProvider>
      </SecureStorageStoreProvider>
    </ClockProvider>
  ));
  local.answer();
  return {
    subscribed: local.subscribed,
    standing: () => standing(),
    show(puzzle: string | null) {
      setId(puzzle);
      flush();
    },
    identify(owner: string | null) {
      store.setValue(LAST_LOCAL_ACCOUNT_ID_KEY, owner);
      flush();
    },
    tomorrow() {
      clock.advance(UTC_DAY_MS);
      flush();
    },
  };
}

test('practice only asks for private results when the position has been a daily puzzle', () => {
  const player = openPractice();
  expect(player.standing()).toBeNull();
  expect(player.subscribed()).toEqual([]);
  player.show(null);
  player.show('second');
  expect(player.standing()).toBeNull();
  expect(player.subscribed()).toEqual([]);

  player.tomorrow();
  expect(player.standing()?.number).toBe(2);
  expect(player.subscribed()).toEqual(['puzzleDailyResultsOwned']);
  player.show('first');
  expect(player.standing()).toMatchObject({ number: 1, score: { stars: 2 } });
  expect(player.subscribed()).toHaveLength(1);

  player.show('practice');
  expect(player.standing()).toBeNull();
  player.show('first');
  expect(player.subscribed()).toHaveLength(2);
  expect(player.standing()?.score?.stars).toBe(2);
});

test('a daily standing follows the current account across a switch or sign-out', () => {
  const player = openPractice();
  player.identify(null);
  player.show('first');
  expect(player.subscribed()).toEqual([]);
  expect(player.standing()?.score).toBeNull();
  player.identify(ME);
  expect(player.standing()?.score?.stars).toBe(2);
  player.identify('33333333-3333-4333-8333-333333333333');
  expect(player.standing()?.score).toBeNull();
  player.identify(null);
  expect(player.standing()?.score).toBeNull();
});
