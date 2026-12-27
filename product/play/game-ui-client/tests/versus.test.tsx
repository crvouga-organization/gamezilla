import { expect, test } from 'bun:test';
import {
  ClockProvider,
  type ClockProviderProps,
} from '@platform/clock-client/solid';
import { render, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { Versus } from '../src/game-stage-overlay/versus';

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
  const view = render(() => (
    <ClockProvider clock={{ now: () => 0 }} timers={timers}>
      <Versus
        round={id() ? { id: id() ?? '', names: ['Alice', 'Bob'] } : undefined}
      />
    </ClockProvider>
  ));
  expect(screen.getByTestId('game-versus').textContent).toBe('AliceVSBob');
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
  expect(pending.size).toBe(1);
  view.unmount();
  expect(pending.size).toBe(0);
});
