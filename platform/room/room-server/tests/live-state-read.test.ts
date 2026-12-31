import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { defineRoom } from '@platform/room-shared/module';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import type { LogEntry } from '@platform/room-shared/types';
import { handleRoomServiceBody } from '../src/handle-room-service';
import { RoomServer } from '../src/room-server';

const POSITION = asKeyword('live-read/position');

function memoryStorage(): RoomStorage {
  const entries: LogEntry[] = [];
  return {
    loadLiveState: async () => null,
    replaceLiveState: async () => false,
    eraseIdentity: async () => {},
    loadEventsAfter: async (_topic, afterSeq) =>
      entries.filter((entry) => entry.seq > afterSeq),
    getLastSeq: async () => entries.at(-1)?.seq ?? 0,
    commitCommand: async (_topic, _commandId, next) => {
      for (const entry of next) entries.push(entry);
    },
    getDedupOutcome: async () => null,
    putDedupOutcome: async () => {},
  };
}

test('service read returns live projected state while readCommittedState keeps the ledger snapshot', async () => {
  const { clock } = createHarnessClock({ startMs: 1_000 });
  let livePosition = 'tick:0';
  const module = defineRoom({
    name: 'live-read-test',
    initial: () => ({ [POSITION]: 'tick:0' }),
    decide: () => ({ ok: true, events: [] }),
    reduce: (state) => state,
    live: {
      start: () => ({
        projectState: (state) => ({ ...state, [POSITION]: livePosition }),
        receiveSignal: () => null,
        stateChanged: () => undefined,
        dispose: () => undefined,
      }),
    },
  });
  const server = new RoomServer({
    topic: 'live-read:room-1',
    module,
    storage: memoryStorage(),
    clock,
  });
  try {
    await server.ready;
    livePosition = 'tick:42';

    expect(await server.readCommittedState()).toEqual({ [POSITION]: 'tick:0' });
    expect(await server.readState()).toEqual({ [POSITION]: 'tick:42' });

    const response = await handleRoomServiceBody(
      { operation: 'read' },
      server,
      {
        identity: 'service',
        disconnect: () => undefined,
      }
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ [POSITION]: 'tick:42' });
  } finally {
    server.dispose();
  }
});
