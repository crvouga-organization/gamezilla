import { expect, test } from 'bun:test';
import type { CommandResult } from '@platform/room-client/room-client';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import { useSpaceDeviceTakeover } from '@product/spaces-client/use-space-device-takeover';
import { UseSpaceDevice } from '@product/spaces-shared/space-device-control';
import { createRoot, createSignal, flush } from 'solid-js';

test('takeover waits for acknowledgment and exposes a rejected request for retry', async () => {
  let receive: ((result: CommandResult) => void) | undefined;
  let sent = 0;
  const room = {
    command: () => ({
      id: `claim-${String(++sent)}`,
      error: null,
      wait: () =>
        new Promise<CommandResult>((resolve) => {
          receive = resolve;
        }),
    }),
  };
  const claim = UseSpaceDevice({ clientId: 'laptop', expectedToken: 'first' });
  const takeover = createRoot(() => useSpaceDeviceTakeover(() => room));
  flush();
  takeover.take(claim);
  flush();
  expect(takeover.pending()).toBe(true);
  takeover.take(claim);
  flush();
  expect(sent).toBe(1);
  receive?.({
    kind: 'refused',
    source: 'server',
    error: { type: ROOM_ERROR_TYPE.conflict, reason: 'control changed' },
  });
  await Promise.resolve();
  flush();
  expect(takeover.pending()).toBe(false);
  expect(takeover.failed()).toBe(true);
  takeover.take(claim);
  flush();
  expect(takeover.failed()).toBe(false);
  receive?.({ kind: 'committed', entries: [], throughSeq: 0 });
  await Promise.resolve();
  flush();
  expect(takeover.pending()).toBe(false);
  expect(takeover.failed()).toBe(false);
});

// regression: news-from-the-room-hid-a-failed-takeover
test('a takeover stays pending, and then failed, while the room keeps bringing news', async () => {
  let refuse: (() => void) | undefined;
  const room = {
    command: () => ({
      id: 'claim',
      error: null,
      wait: () =>
        new Promise<CommandResult>((resolve) => {
          refuse = () =>
            resolve({
              kind: 'refused',
              source: 'server',
              error: {
                type: ROOM_ERROR_TYPE.conflict,
                reason: 'control changed',
              },
            });
        }),
    }),
  };
  const [news, setNews] = createSignal(0);
  const takeover = createRoot(() =>
    useSpaceDeviceTakeover(() => {
      news();
      return room;
    })
  );
  const hearNews = () => {
    setNews((n) => n + 1);
    flush();
  };
  flush();
  takeover.take(UseSpaceDevice({ clientId: 'laptop', expectedToken: 'first' }));
  hearNews();
  expect(takeover.pending()).toBe(true);
  refuse?.();
  await Promise.resolve();
  hearNews();
  expect(takeover.pending()).toBe(false);
  expect(takeover.failed()).toBe(true);
});
