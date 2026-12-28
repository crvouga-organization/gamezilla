import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import {
  ClockProvider,
  type ClockProviderProps,
} from '@platform/clock-client/solid';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { BoardMoves } from '../src/game-screen/index';

afterEach(cleanup);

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

// regression: latest-move-note-cut-off-by-update
test('an update that brings no move leaves the note about the latest one up', () => {
  const pending = new Set<unknown>();
  const timers: ClockProviderProps['timers'] = {
    setTimeout: (fn) => {
      pending.add(fn);
      return fn;
    },
    clearTimeout: (handle) => {
      pending.delete(handle);
    },
    setInterval: () => 0,
    clearInterval: () => {},
  };
  const [record, setRecord] = createSignal(['e4']);
  render(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <ClockProvider clock={{ now: () => 0 }} timers={timers}>
        <BoardMoves
          count={record().length}
          latest={record().at(-1)}
          review={undefined}
          testId="review"
        >
          <p>Moves</p>
        </BoardMoves>
      </ClockProvider>
    </ThemeProvider>
  ));
  setRecord(['e4', 'e5']);
  flush();
  const [timer] = pending;
  setRecord(['e4', 'e5']);
  flush();
  expect(screen.getByRole('status').textContent).toBe('e5');
  expect([...pending]).toEqual([timer]);
});
