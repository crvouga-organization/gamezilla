import { expect, test } from 'bun:test';
import {
  type MobileUpdateLifecycle,
  watchMobileUpdates,
} from '../src/load-platform-ports';

function fakeLifecycle() {
  let foreground = true;
  let online = true;
  const listeners = new Set<(event: 'foreground' | 'online') => void>();
  const lifecycle: MobileUpdateLifecycle = {
    isForeground: () => foreground,
    isOnline: () => online,
    subscribe: (cb) => {
      listeners.add(cb as never);
      return () => {
        listeners.delete(cb as never);
      };
    },
  };
  const emit = (event: 'foreground' | 'online') => {
    for (const cb of [...listeners]) cb(event);
  };
  return {
    lifecycle,
    setForeground(value: boolean) {
      foreground = value;
      if (value) emit('foreground');
    },
    setOnline(value: boolean) {
      online = value;
      if (value) emit('online');
    },
    listenerCount: () => listeners.size,
  };
}

test('checks at once, on foreground and online, every 15s, and stops on disposal', async () => {
  let tick: (() => void) | undefined;
  const state = fakeLifecycle();
  let calls = 0;
  const stop = watchMobileUpdates(
    {
      setInterval(run, ms) {
        expect(ms).toBe(15_000);
        tick = run;
        return 1;
      },
      clearInterval(id) {
        expect(id).toBe(1);
        tick = undefined;
      },
    },
    state.lifecycle,
    async () => {
      calls++;
      if (calls === 1) throw new Error('offline');
    }
  );
  const flush = async () => {
    await Promise.resolve();
    await Promise.resolve();
  };
  expect(calls).toBe(1);
  await flush();
  tick?.();
  expect(calls).toBe(2);
  await flush();
  state.setForeground(false);
  tick?.();
  expect(calls).toBe(2);
  state.setForeground(true);
  expect(calls).toBe(3);
  await flush();
  state.setOnline(false);
  tick?.();
  expect(calls).toBe(3);
  state.setOnline(true);
  expect(calls).toBe(4);
  stop();
  expect(tick).toBeUndefined();
  expect(state.listenerCount()).toBe(0);
});

test('does not stack overlapping checks', async () => {
  let tick: (() => void) | undefined;
  const state = fakeLifecycle();
  let calls = 0;
  let release: (() => void) | undefined;
  const stop = watchMobileUpdates(
    {
      setInterval(run) {
        tick = run;
        return 2;
      },
      clearInterval() {},
    },
    state.lifecycle,
    () =>
      new Promise<void>((resolve) => {
        calls++;
        release = resolve;
      })
  );
  expect(calls).toBe(1);
  tick?.();
  state.setForeground(false);
  state.setForeground(true);
  expect(calls).toBe(1);
  release?.();
  await Promise.resolve();
  await Promise.resolve();
  tick?.();
  expect(calls).toBe(2);
  stop();
});
