import { expect, test } from 'bun:test';
import {
  stageFullRuntime,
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
    yieldTurn: async () => {
      turn += 1;
    },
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
