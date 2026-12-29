import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { useGameTitle } from '@product/game-puzzle-client/use-game-title';
import { usePrepareGames } from '@product/game-puzzle-client/use-prepare-games';
import {
  EnsureGamesLoadedContext,
  GameOutlinesContext,
} from '@product/spaces-client/game-registry-source';
import { cleanup, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';

afterEach(cleanup);

function DailyGame(): JSX.Element {
  usePrepareGames();
  const title = useGameTitle();
  return <>{title('puzzle-game')}</>;
}

test('a daily puzzle is named and on show before its game is asked for', () => {
  const shownWhenAsked: (string | null)[] = [];
  renderWithI18n(() => (
    <GameOutlinesContext
      value={[{ id: 'puzzle-game', title: 'Puzzle Game', bots: false }]}
    >
      <EnsureGamesLoadedContext
        value={() => shownWhenAsked.push(document.body.textContent)}
      >
        <DailyGame />
      </EnsureGamesLoadedContext>
    </GameOutlinesContext>
  ));

  expect(screen.getByText('Puzzle Game')).toBeVisible();
  expect(shownWhenAsked).toEqual(['Puzzle Game']);
});
