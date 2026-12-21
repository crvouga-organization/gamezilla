import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import {
  type GameMenuChoice,
  GameMenuScreen,
} from '@pkgs/game-ui-client-ts/game-menu-screen';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { cleanup, fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

test('GameMenuScreen keeps existing choice buttons connected when choices refresh with updated status', () => {
  const [status, setStatus] = createSignal<string | undefined>(
    'Searching for an opponent…'
  );
  const [lessonStatus, setLessonStatus] = createSignal<string | undefined>(
    undefined
  );
  let clicks = 0;

  const choices = (): readonly GameMenuChoice[] => [
    {
      key: 'multiplayer',
      title: 'Find rated match',
      status: status(),
      destination: 'matchmaking',
      dataSet: { testid: 'game-choice-multiplayer' },
      onClick: () => {
        clicks += 1;
      },
    },
    {
      key: 'how-to-play',
      title: 'How to play',
      status: lessonStatus(),
      destination: 'instructions',
      dataSet: { testid: 'game-choice-how-to-play' },
      onClick: () => undefined,
    },
  ];

  const { container } = renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <GameMenuScreen
        screenId="game-home"
        title="Chess"
        gameId="chess"
        choices={choices()}
      />
    </ThemeProvider>
  ));

  const before = container.querySelector(
    '[data-testid="game-choice-multiplayer"]'
  );
  if (before === null) throw new Error('Missing multiplayer choice button');

  setStatus(undefined);
  setLessonStatus('1 of 13 lessons complete');
  flush();

  const after = container.querySelector(
    '[data-testid="game-choice-multiplayer"]'
  );
  expect(after).toBe(before);
  expect(before.isConnected).toBe(true);

  fireEvent.click(before);
  expect(clicks).toBe(1);
});
