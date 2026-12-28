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

// regression: failed-device-takeover-never-told
test('an update while a takeover is on its way does not swallow its failure', async () => {
  const answers: ((result: CommandResult) => void)[] = [];
  const room = {
    command: () => ({
      id: 'claim',
      error: null,
      wait: () =>
        new Promise<CommandResult>((resolve) => {
          answers.push(resolve);
        }),
    }),
  };
  const [space, setSpace] = createSignal({ room });
  const update = () => {
    setSpace({ room });
    flush();
  };
  const takeover = createRoot(() => useSpaceDeviceTakeover(() => space().room));
  flush();
  takeover.take(UseSpaceDevice({ clientId: 'laptop', expectedToken: 'first' }));
  flush();
  update();
  expect(takeover.pending()).toBe(true);
  answers[0]?.({
    kind: 'refused',
    source: 'server',
    error: { type: ROOM_ERROR_TYPE.conflict, reason: 'control changed' },
  });
  await Promise.resolve();
  flush();
  expect(takeover.failed()).toBe(true);
  update();
  expect(takeover.failed()).toBe(true);
});
