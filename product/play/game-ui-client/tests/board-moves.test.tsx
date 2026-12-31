import { expect, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import {
  ClockProvider,
  type ClockProviderProps,
} from '@platform/clock-client/solid';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import {
  SessionState,
  type SpaceSessionStatus,
} from '@platform/ui-semantic-client/semantic-session';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { BoardMoves } from '../src/game-screen/index';

// regression: move-notice-slides-to-its-new-width
test('new moves replace the timed notice without replaying the record on entry or undo', () => {
  const pending = new Map<unknown, () => void>();
  const timers: ClockProviderProps['timers'] = {
    setTimeout: (fn, ms) => {
      expect(ms).toBe(2000);
      pending.set(fn, fn);
      return fn;
    },
    clearTimeout: (handle) => {
      pending.delete(handle);
    },
    setInterval: () => 0,
    clearInterval: () => {},
  };
  const [count, advance] = createSignal(1);
  const view = render(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <ClockProvider clock={{ now: () => 0 }} timers={timers}>
        <BoardMoves
          count={count()}
          latest={['', 'e4', 'e5', 'Nf3'][count()]}
          review={undefined}
          testId="review"
        >
          <p>Moves</p>
        </BoardMoves>
      </ClockProvider>
    </ThemeProvider>
  ));
  const notice = screen.getByRole('status');
  expect(notice.textContent).toBe('');
  advance(2);
  flush();
  expect(notice.textContent).toBe('e5');
  const first = notice.firstElementChild;
  expect(first).not.toBeNull();
  expect(notice.hasAttribute('data-announcing')).toBe(true);
  advance(3);
  flush();
  expect(notice.textContent).toBe('Nf3');
  expect(notice.firstElementChild).not.toBe(first);
  expect(pending.size).toBe(1);
  for (const done of pending.values()) done();
  pending.clear();
  flush();
  expect(notice.textContent).toBe('');
  expect(notice.hasAttribute('data-announcing')).toBe(false);
  advance(2);
  flush();
  expect(notice.textContent).toBe('');
  advance(3);
  flush();
  expect(pending.size).toBe(1);
  view.unmount();
  expect(pending.size).toBe(0);
});

// regression: move-menu-actions-slide-away
test('a move that arrives while the menu is open leaves its buttons where they are', () => {
  const [count, advance] = createSignal(0);
  render(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <SurfaceStackProvider>
        <BoardMoves
          count={count()}
          latest="e4"
          review={() => {}}
          history={() => {}}
          testId="review"
        >
          <p data-testid="record">{count()}</p>
        </BoardMoves>
      </SurfaceStackProvider>
    </ThemeProvider>
  ));
  fireEvent.click(screen.getByTestId('board-moves'));
  flush();
  const order = () =>
    ['review', 'game-session-history-stats', 'record']
      .map((id) => screen.getByTestId(id))
      .every(
        (element, index, all) =>
          index === 0 ||
          (all[index - 1]?.compareDocumentPosition(element) ?? 0) &
            Node.DOCUMENT_POSITION_FOLLOWING
      );
  const review = screen.getByTestId('review');
  expect(review).toBeDisabled();
  expect(order()).toBe(true);
  advance(1);
  flush();
  expect(screen.getByTestId('review')).toBe(review);
  expect(review).toBeEnabled();
  expect(order()).toBe(true);
});

function boardUnder(sessionStatus: Omit<SpaceSessionStatus, 'content'>) {
  const [status, change] = createSignal(sessionStatus);
  const session = {
    content: null,
    get readOnly() {
      return status().readOnly;
    },
    get paused() {
      return status().paused === true;
    },
    get following() {
      return status().following === true;
    },
  };
  render(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <SurfaceStackProvider>
        <SessionState value={session}>
          <BoardMoves
            count={1}
            latest="e4"
            review={() => {}}
            history={() => {}}
            testId="review"
          >
            <p data-testid="record">e4</p>
          </BoardMoves>
        </SessionState>
      </SurfaceStackProvider>
    </ThemeProvider>
  ));
  return (next: Omit<SpaceSessionStatus, 'content'>) => {
    change(next);
    flush();
  };
}

// regression: moves-menu-snaps-shut-in-a-pause
test('an open move list stays open while play is paused, and only its commands wait', () => {
  const change = boardUnder({ readOnly: false });
  fireEvent.click(screen.getByTestId('board-moves'));
  flush();
  const record = screen.getByTestId('record');
  expect(screen.getByTestId('review')).toBeEnabled();
  change({ readOnly: true, paused: true });
  expect(screen.queryByTestId('record')).toBe(record);
  expect(screen.getByTestId('review')).toBeDisabled();
  expect(screen.getByTestId('game-session-history-stats')).toBeDisabled();
  change({ readOnly: false });
  expect(screen.queryByTestId('record')).toBe(record);
  expect(screen.getByTestId('review')).toBeEnabled();
});

test('a device that follows another has no moves button, paused or not', () => {
  const change = boardUnder({ readOnly: true, following: true });
  expect(screen.queryByTestId('board-moves')).toBeNull();
  change({ readOnly: true, following: true, paused: true });
  expect(screen.queryByTestId('board-moves')).toBeNull();
});
