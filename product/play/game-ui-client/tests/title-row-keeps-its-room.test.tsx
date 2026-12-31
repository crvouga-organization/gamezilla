import { expect, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { screen } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';
import { BoardMoves, GameScreen } from '../src/game-screen/index';

function finishedGame() {
  const [connected, setConnected] = createSignal(true);
  const view = render(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 757 }}>
      <GameScreen
        screenId="game-session-result"
        title="Quoridor"
        facts={<p>Unrated</p>}
        boardMenu={
          <Show when={connected()}>
            <BoardMoves
              count={1}
              latest="e4"
              review={undefined}
              testId="review"
            >
              <p>Moves</p>
            </BoardMoves>
          </Show>
        }
      >
        <p>Board</p>
      </GameScreen>
    </ThemeProvider>
  ));
  return { view, setConnected };
}

const menuRoom = () =>
  document.querySelector('[data-game-heading] [data-board-menu]');

// regression: result-page-jumps-when-the-connection-drops
test('the title row keeps the room of its moves button while the connection is lost', () => {
  const { view, setConnected } = finishedGame();
  expect(screen.queryByTestId('board-moves')).not.toBeNull();
  expect(menuRoom()).not.toBeNull();
  setConnected(false);
  flush();
  expect(screen.queryByTestId('board-moves')).toBeNull();
  expect(menuRoom()).not.toBeNull();
  setConnected(true);
  flush();
  expect(screen.queryByTestId('board-moves')).not.toBeNull();
  view.unmount();
});

test('a screen that never had a moves button gives it no room', () => {
  const view = render(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 757 }}>
      <GameScreen
        screenId="game-session-result"
        title="Quoridor"
        facts={<p>Unrated</p>}
      >
        <p>Board</p>
      </GameScreen>
    </ThemeProvider>
  ));
  expect(menuRoom()).toBeNull();
  view.unmount();
});
