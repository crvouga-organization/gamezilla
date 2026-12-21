import { expect, test } from 'bun:test';
import {
  stageFullRuntime,
  stageTabImports,
  yieldMacrotask,
} from '@libs/app-root-client-ts/turn-gap';

test('a macrotask yield is not a microtask', async () => {
  let ran = false;
  const pending = yieldMacrotask().then(() => {
    ran = true;
  });
  await Promise.resolve();
  expect(ran).toBe(false);
  await pending;
  expect(ran).toBe(true);
});

test('the environment, the client, and the paint each get their own turn', async () => {
  let turn = 0;
  const seen: number[] = [];
  const ready = await stageFullRuntime({
    yieldTurn: () =>
      new Promise<void>((resolve) => {
        turn += 1;

        resolve();
      }),
    createEnv: () => {
      seen.push(turn);
      return 'env';
    },
    createClient: (env) => {
      seen.push(turn);
      return `${env}-client`;
    },
  });
  seen.push(turn);
  expect(seen).toEqual([1, 2, 3]);
  expect(ready).toEqual({ env: 'env', client: 'env-client' });
});

test('tab imports settle in separate turns and a failed tab does not block the rest', async () => {
  const events: string[] = [];
  await stageTabImports(
    [
      async () => {
        events.push('notifications');
        throw new Error('offline');
      },
      async () => {
        events.push('search');
      },
    ],
    () => false,
    async () => {
      events.push('yield');
    }
  );
  expect(events).toEqual(['yield', 'notifications', 'yield', 'search']);
});

test('disposing the app while yielding cancels the next tab import', async () => {
  let disposed = false;
  let loaded = false;
  await stageTabImports(
    [
      async () => {
        loaded = true;
      },
    ],
    () => disposed,
    async () => {
      disposed = true;
    }
  );
  expect(loaded).toBe(false);
});
