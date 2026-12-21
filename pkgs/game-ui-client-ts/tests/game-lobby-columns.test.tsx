import { afterEach, expect, test } from 'bun:test';
import {
  GameLobbyDock,
  GameLobbyScreen,
  GameModeCard,
} from '@pkgs/game-ui-client-ts/game-lobby';
import { PreparationStep } from '@pkgs/game-ui-client-ts/game-menu-screen';
import { Button } from '@pkgs/ui-root-client-ts/button';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { cleanup, render, screen } from '@solidjs/testing-library';

afterEach(cleanup);

function renderLobby(width: number, columns: 'one' | 'two') {
  return render(() => (
    <ThemeProvider fixedLayout={{ width, height: 900 }}>
      <GameLobbyScreen
        screenId="vs-human"
        columns={columns}
        aside={<p data-testid="terms">Untimed</p>}
        exit={<p data-testid="exit">Cancel game</p>}
        dock={
          <GameLobbyDock>
            <Button title="Start game" variant="solid" size="lg" />
          </GameLobbyDock>
        }
      >
        <GameModeCard eyebrow="Play with friends" title="Connect Four" />
      </GameLobbyScreen>
    </ThemeProvider>
  ));
}

function parts(container: HTMLElement) {
  const side = container.querySelector<HTMLElement>(
    '[data-component="GameLobbyScreen"] > aside'
  );
  const scroller = container.querySelector<HTMLElement>(
    '[data-component="ScrollView"]'
  );
  const dock = container.querySelector<HTMLElement>(
    '[data-component="GameLobbyDock"]'
  );
  if (scroller === null || dock === null)
    throw new Error('Expected a lobby with a scroller and a dock');
  return { side, scroller, dock };
}

test('two columns on a wide host: the aside, the dock and the exit share the second column in that order', () => {
  const { container } = renderLobby(1440, 'two');
  const { side, scroller, dock } = parts(container);
  if (side === null) throw new Error('Expected the second column');
  const terms = screen.getByTestId('terms');
  const exit = screen.getByTestId('exit');
  expect([...side.children].map((part) => part.contains(terms))).toEqual([
    true,
    false,
    false,
  ]);
  expect(side.children[1]?.contains(dock)).toBe(true);
  expect(side.children[2]?.contains(exit)).toBe(true);
  expect(scroller.contains(terms)).toBe(false);
});

test.each([
  [390, 'two'],
  [1440, 'one'],
] as const)(
  'at %ipx with columns %s the aside and the exit close the scrolling body over the dock',
  (width, columns) => {
    const { container } = renderLobby(width, columns);
    const { side, scroller, dock } = parts(container);
    expect(side).toBeNull();
    expect(scroller.contains(screen.getByTestId('terms'))).toBe(true);
    expect(scroller.contains(screen.getByTestId('exit'))).toBe(true);
    expect(scroller.contains(dock)).toBe(false);
  }
);

test('opening a table reserves the same status space as the ready command', () => {
  const { container } = render(() => (
    <>
      <PreparationStep task="opening">Open table</PreparationStep>
      <PreparationStep task="start" progress="One seat is open">
        Ready
      </PreparationStep>
      <PreparationStep task="practice">Practice</PreparationStep>
    </>
  ));
  const docks = container.querySelectorAll('[data-component="GameLobbyDock"]');
  expect(
    Array.from(docks, (dock) =>
      dock.querySelector('[data-lines]')?.getAttribute('data-lines')
    )
  ).toEqual(['2', '2', undefined]);
});
