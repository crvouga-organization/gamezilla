import { expect, test } from 'bun:test';
import type { CommandResult } from '@platform/room-client/room-client';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import { useSpaceDeviceTakeover } from '@product/spaces-client/use-space-device-takeover';
import { UseSpaceDevice } from '@product/spaces-shared/space-device-control';
import { createRoot, flush } from 'solid-js';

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
