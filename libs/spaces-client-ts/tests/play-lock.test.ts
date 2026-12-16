import { expect, test } from 'bun:test';
import { createPlayLock } from '@libs/spaces-client-ts/use-game-screen';
import { createRoot, createSignal, flush } from 'solid-js';

test('navigation checks the current board and releases it on completion or unmount', () => {
  const lock = createPlayLock();
  const [active, setActive] = createSignal(true);
  const dispose = createRoot((dispose) => {
    lock.hold(active);
    return dispose;
  });
  expect(lock.held()).toBe(true);
  setActive(false);
  flush();
  expect(lock.held()).toBe(false);
  setActive(true);
  flush();
  expect(lock.held()).toBe(true);
  dispose();
  flush();
  expect(lock.held()).toBe(false);
});
