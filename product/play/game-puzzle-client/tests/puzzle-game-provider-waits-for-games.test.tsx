import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import {
  PuzzleGameProvider,
  usePuzzleGame,
} from '@product/game-puzzle-client/puzzle-feed-game-context';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { PUZZLE_TURN_GAMES } from './puzzle-turn-games';

afterEach(cleanup);

const EMPTY_TURN_GAMES = createTurnGames([]);

function PuzzleReadyProbe(props: {
  readonly onReady: (gameId: string) => void;
}): null {
  props.onReady(usePuzzleGame().gameId);
  return null;
}

// regression: health-chess-puzzle-crashes-before-games-load
test('puzzle screens wait for deferred games instead of crashing that the game offers no puzzles', () => {
  const [rules, setRules] = createSignal(EMPTY_TURN_GAMES);
  let readyGameId: string | undefined;
  renderWithI18n(() => (
    <TurnGamesProvider rules={rules()} presentations={[]}>
      <PuzzleGameProvider gameId="puzzle-game" client={{ Board: () => null }}>
        <PuzzleReadyProbe
          onReady={(gameId) => {
            readyGameId = gameId;
          }}
        />
      </PuzzleGameProvider>
    </TurnGamesProvider>
  ));

  expect(readyGameId).toBeUndefined();

  setRules(PUZZLE_TURN_GAMES);
  flush();

  expect(readyGameId).toBe('puzzle-game');
});

test('a loaded game that offers no puzzles still fails closed', () => {
  expect(() =>
    renderWithI18n(() => (
      <TurnGamesProvider rules={PUZZLE_TURN_GAMES} presentations={[]}>
        <PuzzleGameProvider gameId="plain-game" client={{ Board: () => null }}>
          <PuzzleReadyProbe onReady={() => undefined} />
        </PuzzleGameProvider>
      </TurnGamesProvider>
    ))
  ).toThrow('plain-game: the game offers no puzzles');
});
