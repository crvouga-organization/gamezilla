import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { GuidedPlay } from '@product/game-ui-client/game-activity';
import {
  GameBoardSurface,
  GameBoardTemplate,
} from '@product/game-ui-client/game-session-layout';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';

afterEach(cleanup);

test('changing turn, history and commands keeps the focused board and clock mounted', () => {
  const [review, setReview] = createSignal(false);
  const view = renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <GameBoardTemplate
        seatCount={4}
        status={review() ? 'Move 1' : 'Your turn'}
        history={<Show when={review()}>Column 4</Show>}
        actions={
          <button type="button">{review() ? 'Return' : 'Review'}</button>
        }
      >
        <GameBoardSurface players={<span role="timer">3:00</span>}>
          <button type="button" aria-disabled={review() ? 'true' : 'false'}>
            Inspect position
          </button>
        </GameBoardSurface>
      </GameBoardTemplate>
    </ThemeProvider>
  ));
  const board = screen.getByText('Inspect position');
  const clock = screen.getByRole('timer');
  board.focus();
  expect(clock.closest('[data-seats-3plus="true"]')).toBeTruthy();
  expect(clock.closest('[data-seat-count="4"]')).toBeTruthy();
  expect(
    screen.getByText('Your turn').closest('[data-stage-status]')
  ).toBeTruthy();
  setReview(true);
  flush();
  expect(document.activeElement).toBe(board);
  expect(board.getAttribute('aria-disabled')).toBe('true');
  expect(screen.getByRole('timer')).toBe(clock);
  expect(
    screen.getByText('Column 4').closest('[data-game-slot="history"]')
  ).toBeTruthy();
  expect(
    screen.getByText('Return').closest('[data-game-slot="controls"]')
  ).toBeTruthy();
  setReview(false);
  flush();
  expect(view.container.querySelectorAll('[data-game-board]')).toHaveLength(1);
  expect(screen.getByText('Inspect position')).toBe(board);
  expect(screen.queryByText('Column 4')).toBeNull();
});

test('a spectator can return to lesson details after the completion dialog closes', () => {
  const [covered, setCovered] = createSignal(true);
  renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 1280, height: 800 }}>
      <GuidedPlay
        task="lesson"
        controlsCovered={covered()}
        objective="Advance your pawn"
        commands={null}
        explanation="Move one square"
      >
        <div>Position</div>
      </GuidedPlay>
    </ThemeProvider>
  ));
  const details = screen.getByTestId('practice-details');
  expect(
    details.closest('[data-controls-covered][inert][aria-hidden="true"]')
  ).toBeTruthy();
  setCovered(false);
  flush();
  expect(details.closest('[inert], [data-controls-covered]')).toBeNull();
  expect(screen.getByRole('button', { name: 'How it works' })).toBe(details);
  details.focus();
  expect(document.activeElement).toBe(details);
});
