import { afterEach, expect, test } from 'bun:test';
import { GameTurnPill } from '@platform/game-ui-client/game-turn-pill';
import { cleanup, within } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderUi } from './render';

afterEach(cleanup);

// regression: turn-words-shift-when-they-wrap
test('new turn words replace the line instead of moving it', () => {
  const [words, setWords] = createSignal('Your turn.');
  const view = renderUi(() => (
    <GameTurnPill live look="plain" title={words()} />
  ));
  const screen = within(view.container);
  const line = screen.getByText('Your turn.').parentElement;
  const status = screen.getByRole('status');
  setWords('Ana takes the trick. Your turn.');
  flush();
  expect(
    screen.getByText('Ana takes the trick. Your turn.').parentElement
  ).not.toBe(line);
  expect(screen.getByRole('status')).toBe(status);
});
