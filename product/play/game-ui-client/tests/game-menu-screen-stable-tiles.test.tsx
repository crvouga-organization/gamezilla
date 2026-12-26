import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import {
  type GameMenuChoice,
  GameMenuScreen,
} from '@product/game-ui-client/game-menu-screen';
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
  const [opening, setOpening] = createSignal<string | undefined>(undefined);
  let clicks = 0;

  const choices = (): readonly GameMenuChoice[] => [
    {
      key: 'multiplayer',
      title: 'Find a match',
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

  const { getByTestId } = renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <GameMenuScreen
        screenId="game-home"
        title="Chess"
        gameId="chess"
        choices={choices()}
        opening={opening()}
      />
    </ThemeProvider>
  ));

  const before = getByTestId('game-choice-multiplayer');
  before.focus();
  setOpening('multiplayer');
  setStatus(undefined);
  setLessonStatus('1 of 13 lessons complete');
  flush();

  expect(getByTestId('game-choice-multiplayer')).toBe(before);
  expect(before.isConnected).toBe(true);
  expect(document.activeElement).toBe(before);
  expect(before.getAttribute('aria-busy')).toBe('true');
  setOpening(undefined);
  flush();
  expect(before.hasAttribute('aria-busy')).toBe(false);
  expect(document.activeElement).toBe(before);

  fireEvent.click(before);
  expect(clicks).toBe(1);
});
