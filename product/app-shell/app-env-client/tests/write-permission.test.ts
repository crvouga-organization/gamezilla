import { describe, expect, test } from 'bun:test';
import type { Timers } from '@platform/clock-shared/types';
import type {
  AppLifecycle,
  AppLifecycleEvent,
} from '@platform/sync-engine-shared/app-lifecycle';
import { keepWritePermissionWarm } from '../src/write-permission';

const timers: Timers = {
  setTimeout: () => 0,
  clearTimeout: () => undefined,
  setInterval: () => 0,
  clearInterval: () => undefined,
};

function fakeLifecycle(initiallyForeground: boolean) {
  let foreground = initiallyForeground;
  const listeners = new Set<(event: AppLifecycleEvent) => void>();
  const lifecycle: AppLifecycle = {
    isForeground: () => foreground,
    isOnline: () => true,
    subscribe: (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };
  return {
    lifecycle,
    emit: (event: AppLifecycleEvent) => {
      if (event === 'foreground') foreground = true;
      if (event === 'background') foreground = false;
      for (const cb of listeners) cb(event);
    },
  };
}

describe('keepWritePermissionWarm', () => {
  test('defers priming until foreground when askImmediately is false', async () => {
    const { lifecycle, emit } = fakeLifecycle(false);
    let primes = 0;
    const stop = keepWritePermissionWarm({
      prime: async () => {
        primes += 1;
      },
      timers,
      lifecycle,
      askImmediately: false,
    });
    expect(primes).toBe(0);
    emit('foreground');
    await Promise.resolve();
    expect(primes).toBe(1);
    stop();
  });

  test('re-primes reads on every return to foreground', async () => {
    const { lifecycle, emit } = fakeLifecycle(true);
    let primes = 0;
    const stop = keepWritePermissionWarm({
      prime: async () => {
        primes += 1;
      },
      timers,
      lifecycle,
      askImmediately: false,
    });
    await Promise.resolve();
    expect(primes).toBe(1);
    emit('background');
    emit('foreground');
    await Promise.resolve();
    expect(primes).toBe(2);
    stop();
    emit('background');
    emit('foreground');
    await Promise.resolve();
    expect(primes).toBe(2);
  });
});
