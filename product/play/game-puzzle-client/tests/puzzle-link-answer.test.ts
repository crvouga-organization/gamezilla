import { expect, test } from 'bun:test';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { waitForLinkedPuzzle } from '@product/game-puzzle-client/puzzle-link-answer';

function openLink() {
  const answer = Promise.withResolvers<boolean>();
  const listeners = new Set<() => void>();
  let online = true;
  const shown: boolean[] = [];
  const held: { readonly unsubscribe: () => void }[] = [];
  const answered = waitForLinkedPuzzle({
    engine: {
      subscribeQueries: () => ({
        ready: answer.promise,
        unsubscribe: () => answer.resolve(false),
      }),
      waitForFirstSync: () => Promise.resolve(),
      status: {
        getSnapshot: () => ({ ...INITIAL_SYNC_STATUS, online }),
        subscribe: (listener) => {
          const changed = () => listener({ ...INITIAL_SYNC_STATUS, online });
          listeners.add(changed);
          return () => listeners.delete(changed);
        },
      },
    },
    id: 'puzzle-1',
    hold: (handle) => held.push(handle),
    showConnection: (now) => shown.push(now),
  });
  return {
    shown,
    answered,
    arrive: () => answer.resolve(true),
    fail: () => answer.reject(new Error('Puzzle query failed')),
    connection: (now: boolean) => {
      online = now;
      for (const changed of [...listeners]) changed();
    },
    leave: () => {
      for (const handle of held) handle.unsubscribe();
    },
    watching: () => listeners.size,
  };
}

// regression: puzzle-link-opening-forever-without-a-server
test('a puzzle link that waits for the server says so when the connection is found missing', () => {
  const link = openLink();
  expect(link.shown).toEqual([true]);
  link.connection(false);
  expect(link.shown).toEqual([true, false]);
});

test('a puzzle link opens by itself once the server answers after all', async () => {
  const link = openLink();
  link.connection(false);
  link.connection(true);
  link.arrive();
  expect(await link.answered).toBe(true);
  expect(link.shown).toEqual([true, false, true]);
  link.connection(false);
  expect(link.shown).toEqual([true, false, true]);
});

test('leaving a puzzle link that still waits stops following the connection', async () => {
  const link = openLink();
  link.leave();
  expect(await link.answered).toBe(false);
  expect(link.watching()).toBe(0);
});

test('a rejected puzzle query releases the connection listener before retry', async () => {
  const link = openLink();
  link.fail();
  await expect(link.answered).rejects.toThrow('Puzzle query failed');
  expect(link.watching()).toBe(0);
  link.connection(false);
  expect(link.shown).toEqual([true]);
});
