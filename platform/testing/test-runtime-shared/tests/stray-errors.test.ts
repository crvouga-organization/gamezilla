import { afterEach, describe, expect, test } from 'bun:test';
import type { StrayErrors } from '@platform/test-runtime-shared/stray-errors';
import {
  hearStrayErrors,
  reportStrayErrors,
} from '@platform/test-runtime-shared/stray-errors';

const forgotten: (() => void)[] = [];

afterEach(() => {
  for (const forget of forgotten.splice(0)) forget();
});

function report(settle?: () => Promise<void>) {
  const listeners = new Set<(error: unknown) => void>();
  const source: StrayErrors = {
    listen: (hear) => {
      listeners.add(hear);
      return () => {
        listeners.delete(hear);
      };
    },
    ...(settle === undefined ? {} : { settle }),
  };
  const forget = reportStrayErrors(source);
  forgotten.push(forget);
  return {
    forget,
    throws: (error: unknown) => {
      for (const hear of listeners) hear(error);
    },
  };
}

function hearing() {
  const heard: unknown[] = [];
  return {
    heard,
    ...hearStrayErrors((error) => {
      heard.push(error);
    }),
  };
}

describe('errors that nothing in a scenario handles', () => {
  test('are heard from every environment that reports them', () => {
    const page = report();
    const process = report();
    const { heard } = hearing();
    page.throws('a click handler');
    process.throws(undefined);
    expect(heard).toEqual(['a click handler', undefined]);
  });

  test('are heard until the listening stops, by everybody who listens', () => {
    const page = report();
    const first = hearing();
    const second = hearing();
    page.throws(1);
    first.stop();
    page.throws(2);
    second.stop();
    page.throws(3);
    expect(first.heard).toEqual([1]);
    expect(second.heard).toEqual([1, 2]);
  });

  test('are no longer heard from an environment that was taken down', () => {
    const page = report();
    page.forget();
    const { heard } = hearing();
    page.throws('nobody');
    expect(heard).toEqual([]);
  });
});

test('settling waits for each environment that may still report something', async () => {
  const order: string[] = [];
  const slow = report(async () => {
    await Promise.resolve();
    slow.throws('late');
    order.push('slow');
  });
  report();
  report(() => {
    order.push('fast');
    return Promise.resolve();
  });
  const { heard, settle } = hearing();
  await settle();
  expect(heard).toEqual(['late']);
  expect(order).toEqual(['slow', 'fast']);
});
