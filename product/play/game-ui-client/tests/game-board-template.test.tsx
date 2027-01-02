import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { GuidedPlay } from '@product/game-ui-client/game-activity';
import {
  GameBoardSurface,
  GameBoardTemplate,
} from '@product/game-ui-client/game-session-layout';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';

afterEach(cleanup);

function mountResult(
  activity: 'play' | 'match' | 'puzzle',
  initial: 'playing' | 'dismissed',
  status: string | null = 'Game status'
) {
  const [finished, setFinished] = createSignal(initial === 'dismissed');
  renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <SurfaceStackProvider>
        <GameBoardTemplate
          activity={activity}
          status={status}
          sheet={finished() ? <p>You won</p> : undefined}
          initialResultDismissed={initial === 'dismissed'}
          detailsOnly={activity === 'play'}
          primaryInResultOnly
          primaryAction={
            <button type="button" onClick={() => setFinished(false)}>
              {activity === 'puzzle' ? 'Next puzzle' : 'Rematch'}
            </button>
          }
        >
          <GameBoardSurface>
            <button type="button">Inspect position</button>
          </GameBoardSurface>
        </GameBoardTemplate>
      </SurfaceStackProvider>
    </ThemeProvider>
  ));
  return () => {
    setFinished(true);
    flush();
  };
}

function reopenResult() {
  const trigger = screen.getByRole('button', { name: 'Show result' });
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = screen.getByRole('dialog');
  expect(dialog.contains(document.activeElement)).toBe(true);
  expect(screen.queryByRole('button', { name: 'Show result' })).toBeNull();
  return dialog;
}

test('an automatic match result reserves the Show result row without an empty scroll region', () => {
  const finish = mountResult('match', 'playing', null);
  finish();
  const row = document.querySelector('[data-stage-status][data-has-result]');
  expect(row?.childElementCount).toBe(0);
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  flush();
  const trigger = screen.getByRole('button', { name: 'Show result' });
  expect(trigger.closest('[data-stage-status]')).toBe(row);
});

// regression: #5293
test('a cleared status keeps its room so the board stays in place', () => {
  const [status, setStatus] = createSignal<string | null>('Your turn');
  renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <GameBoardTemplate activity="play" status={status()}>
        <GameBoardSurface>
          <button type="button">Inspect position</button>
        </GameBoardSurface>
      </GameBoardTemplate>
    </ThemeProvider>
  ));
  const room = document.querySelector('[data-game-information]');
  expect(room?.hasAttribute('data-has-status')).toBe(true);
  setStatus(null);
  flush();
  expect(document.querySelector('[data-stage-status]')).toBeNull();
  expect(room?.hasAttribute('data-has-status')).toBe(true);
});

test.each(['play', 'match', 'puzzle'] as const)(
  'Escape returns focus to Show result after reopening a %s result',
  (activity) => {
    mountResult(activity, 'dismissed');
    fireEvent.keyDown(reopenResult(), { key: 'Escape' });
    flush();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Show result' })).toHaveFocus();
  }
);

test.each(['match', 'puzzle'] as const)(
  'automatic %s results return focus to the board before and after advancing',
  (activity) => {
    const finish = mountResult(activity, 'playing');
    const board = screen.getByRole('button', { name: 'Inspect position' });
    const dismissAutomaticResult = () => {
      board.focus();
      finish();
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
      flush();
      expect(board).toHaveFocus();
    };
    dismissAutomaticResult();
    reopenResult();
    fireEvent.click(
      screen.getByRole('button', {
        name: activity === 'puzzle' ? 'Next puzzle' : 'Rematch',
      })
    );
    flush();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByTestId('game-show-result')).toBeNull();
    dismissAutomaticResult();
  }
);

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
