import { afterEach, expect, test } from 'bun:test';
import { PuzzleFeedContext } from '@libs/game-puzzle-client-ts/puzzle-feed-context';
import { PuzzleGameProvider } from '@libs/game-puzzle-client-ts/puzzle-game-context';
import { PuzzleReviewBoard } from '@libs/game-puzzle-client-ts/puzzle-review-board';
import { DEFAULT_PUZZLE_FEED_CONFIG } from '@libs/game-puzzle-shared-ts/feed-config';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { TurnGamesProvider } from '@pkgs/turn-game-client-ts/turn-games-context';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { StageProviders } from './puzzle-stage-providers';
import { game } from './sprint-fixture';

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
              fen="start"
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
  const frame = screen.getByTestId('chess-puzzle-board-frame');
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
