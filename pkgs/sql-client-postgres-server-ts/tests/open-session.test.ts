import { expect, test } from 'bun:test';
import { openSession } from '@pkgs/sql-client-postgres-server-ts/open-session';

// regression: postgres-failed-open-session-leak
for (const phase of ['transport', 'schema'] as const) {
  test(`failed ${phase} closes the connection and preserves the cause`, async () => {
    const calls: string[] = [];
    const error = new Error(phase);
    await expect(
      openSession({
        connect: () => {
          calls.push('connect');
          if (phase === 'transport') return Promise.reject(error);
          return Promise.resolve();
        },
        initialize: () =>
          new Promise<never>(() => {
            calls.push('schema');
            throw error;
          }),
        close: () =>
          new Promise<never>(() => {
            calls.push('close');
            throw new Error('cleanup');
          }),
        observe: async (stage, run) => {
          calls.push(`start:${stage}`);
          try {
            await run();
          } finally {
            calls.push(`end:${stage}`);
          }
        },
      })
    ).rejects.toBe(error);
    expect(calls.at(-1)).toBe('close');
    expect(calls).toContain(`end:${phase}`);
    expect(calls.filter((call) => call === 'close')).toHaveLength(1);
  });
}

test('successful opens retain the session and observe transport before schema', async () => {
  const calls: string[] = [];
  await openSession({
    connect: () =>
      new Promise<void>((resolve) => {
        calls.push('connect');

        resolve();
      }),
    initialize: () =>
      new Promise<void>((resolve) => {
        calls.push('schema');

        resolve();
      }),
    close: () =>
      new Promise<void>((resolve) => {
        calls.push('close');

        resolve();
      }),
    observe: async (stage, run) => {
      calls.push(stage);
      await run();
    },
  });
  expect(calls).toEqual(['transport', 'connect', 'schema', 'schema']);
});
