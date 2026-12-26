import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { PuzzleFeedContext } from '@product/game-puzzle-client/puzzle-feed-context';
import { PuzzleGameProvider } from '@product/game-puzzle-client/puzzle-feed-game-context';
import { PuzzleReviewBoard } from '@product/game-puzzle-client/puzzle-review-board';
import { DEFAULT_PUZZLE_FEED_CONFIG } from '@product/game-puzzle-shared/puzzle-feed-config';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { game } from './puzzle-challenges/puzzle-challenge-fixture';
import { StageProviders } from './puzzle-practice/puzzle-feed/puzzle-feed-stage-providers';

afterEach(cleanup);

function showReview(hideFutureMoves?: true) {
  const games = createTurnGames([
    {
      rules: game.rules,
      capabilities: {
        puzzles: { ...game.puzzles, lineMode: 'solver-only' },
      },
    },
  ]);
  const [solveIdx, seek] = createSignal(0);
  renderWithI18n(() => (
    <StageProviders viewport={{ width: 320, height: 667 }}>
      <TurnGamesProvider rules={games} presentations={[]}>
        <PuzzleGameProvider
          gameId={game.rules.id}
          client={{ Board: () => null }}
        >
          <PuzzleFeedContext.Provider
            value={{
              config: () => DEFAULT_PUZZLE_FEED_CONFIG,
              setConfig: () => undefined,
              poolReady: () => true,
              configReady: () => true,
            }}
          >
            <PuzzleReviewBoard
              scope="statistics"
              companionId={undefined}
              initialPosition="start"
              moves="first finish"
              reviewCursor={
                hideFutureMoves
                  ? { solveIdx, seek, hideFutureMoves }
                  : { solveIdx, seek }
              }
            />
          </PuzzleFeedContext.Provider>
        </PuzzleGameProvider>
      </TurnGamesProvider>
    </StageProviders>
  ));
  const frame = screen.getByTestId('puzzle-feed-board-frame');
  frame.getBoundingClientRect = () => new DOMRect(0, 0, 300, 300);
  frame.dispatchEvent(new Event('ui-testing:element-layout'));
  flush();
  return solveIdx;
}

const button = (name: string) => screen.getByRole('button', { name });

test('a solver-only line can advance from an empty move list without exposing either solution move', () => {
  const at = showReview(true);
  expect(screen.queryByRole('button', { name: 'first' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'finish' })).toBeNull();
  fireEvent.click(button('Next move'));
  flush();
  expect(at()).toBe(1);
  expect(button('first')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'finish' })).toBeNull();
  fireEvent.click(button('Next move'));
  flush();
  expect(at()).toBe(2);
  expect(button('finish')).toBeVisible();
});

test('ordinary solved review keeps all moves visible and selectable at the opening', () => {
  const at = showReview();
  expect(at()).toBe(0);
  expect(button('first')).toBeVisible();
  fireEvent.click(button('finish'));
  flush();
  expect(at()).toBe(2);
});
