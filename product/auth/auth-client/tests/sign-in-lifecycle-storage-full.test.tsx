import { afterEach, expect, test } from 'bun:test';
import type { SecureStorage } from '@platform/secure-storage-shared/interface';
import { cleanup } from '@solidjs/testing-library';
import { signInLifecycleFixture } from './sign-in-lifecycle-fixture';

afterEach(cleanup);

function quotaStorage(failDeletes: boolean): SecureStorage {
  const quota = () => new DOMException('full', 'QuotaExceededError');
  return {
    getItem: () => Promise.resolve(null),
    setItem: () => Promise.reject(quota()),
    deleteItem: () =>
      failDeletes ? Promise.reject(quota()) : Promise.resolve(),
    subscribe: () => () => undefined,
  };
}

function collectUnhandled(): {
  readonly seen: unknown[];
  stop: () => void;
} {
  const seen: unknown[] = [];
  const handler = (reason: unknown) => {
    seen.push(reason);
  };
  process.on('unhandledRejection', handler);
  return { seen, stop: () => process.off('unhandledRejection', handler) };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

test('starting sign-in runs the attempt and stays loading when storage is full', async () => {
  const fixture = await signInLifecycleFixture({
    storage: quotaStorage(false),
  });
  const unhandled = collectUnhandled();
  try {
    let attempted = false;
    await fixture.lifecycle.start(async () => {
      attempted = true;
    });
    await settle();
    expect(attempted).toBe(true);
    expect(fixture.lifecycle.phase()).toBe('loading');
    expect(unhandled.seen).toEqual([]);
  } finally {
    unhandled.stop();
  }
});

test('a failed attempt still reports the error when clearing pending fails', async () => {
  const fixture = await signInLifecycleFixture({
    storage: quotaStorage(true),
  });
  const unhandled = collectUnhandled();
  try {
    const failure = new Error('Provider declined sign-in');
    await fixture.lifecycle.start(async () => {
      throw failure;
    });
    await settle();
    expect(fixture.lifecycle.phase()).toBe('error');
    expect(fixture.lifecycle.error()).toBe(failure);
    expect(unhandled.seen).toEqual([]);
  } finally {
    unhandled.stop();
  }
});
