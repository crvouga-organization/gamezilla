import { afterEach, expect, test } from 'bun:test';
import {
  ClockProvider,
  type ClockProviderProps,
} from '@platform/clock-client/solid';
import { cleanup, render, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { Versus } from '../src/game-stage-overlay/index';

afterEach(cleanup);

test('a round reveals its players once, dismisses and cancels its timer on exit', () => {
  const pending = new Map<unknown, () => void>();
  const timers: ClockProviderProps['timers'] = {
    setTimeout: (fn, ms) => {
      expect(ms).toBe(1350);
      pending.set(fn, fn);
      return fn;
    },
    clearTimeout: (handle) => {
      pending.delete(handle);
    },
    setInterval: () => 0,
    clearInterval: () => {},
  };
  const [id, setId] = createSignal<string | undefined>('one');
  const names = () =>
    id() === 'two' ? ['Alice', 'Bob', 'Casey'] : ['Alice', 'Bob'];
  const view = render(() => (
    <ClockProvider clock={{ now: () => 0 }} timers={timers}>
      <Versus round={id() ? { id: id() ?? '', names: names() } : undefined} />
    </ClockProvider>
  ));
  expect(screen.getByTestId('game-versus').textContent).toBe('AliceVSBob');
  expect(
    screen.getByTestId('game-versus').hasAttribute('data-seats-3plus')
  ).toBe(false);
  for (const done of pending.values()) done();
  pending.clear();
  flush();
  expect(screen.queryByTestId('game-versus')).toBeNull();
  setId(undefined);
  flush();
  setId('one');
  flush();
  expect(screen.queryByTestId('game-versus')).toBeNull();
  setId('two');
  flush();
  expect(screen.getByTestId('game-versus')).toBeVisible();
  expect(
    screen.getByTestId('game-versus').getAttribute('data-seats-3plus')
  ).toBe('true');
  expect(pending.size).toBe(1);
  view.unmount();
  expect(pending.size).toBe(0);
});

// regression: game-intro-cut-off-by-update
test('an update that leaves the round as it is does not hide its players', () => {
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
  const [round, setRound] = createSignal({
    id: 'one',
    names: ['Alice', 'Bob'],
  });
  render(() => (
    <ClockProvider clock={{ now: () => 0 }} timers={timers}>
      <Versus round={round()} />
    </ClockProvider>
  ));
  const [timer] = pending;
  setRound((shown) => ({ ...shown }));
  flush();
  expect(screen.getByTestId('game-versus').textContent).toBe('AliceVSBob');
  expect([...pending]).toEqual([timer]);
});
