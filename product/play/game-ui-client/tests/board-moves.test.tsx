import { expect, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import {
  ClockProvider,
  type ClockProviderProps,
} from '@platform/clock-client/solid';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { BoardMoves } from '../src/game-screen/index';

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
  expect(notice.hasAttribute('data-announcing')).toBe(true);
  advance(3);
  flush();
  expect(notice.textContent).toBe('Nf3');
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
