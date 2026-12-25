import { expect, test } from 'bun:test';
import {
  CounterIncremented,
  CounterRoomAttr,
  Increment,
} from '@product/spaces-shared/counter';
import { composeSpaceRoomModule } from '@product/spaces-shared/load-game-plugins';
import { gameIds, gameRegistry } from '../src/game-registry';
import entry from '../src/space-room.actor';

test('the bundled space registry rebases a pending command on a committed update', async () => {
  const module = composeSpaceRoomModule(gameRegistry, {
    now: () => 100,
    authority: false,
    random: () => 0,
  });
  const event = CounterIncremented({});
  const command = { id: 'queued', payload: Increment({}), ts: 99 };
  const data = {
    identity: 'alice',
    seed: module.initial(),
    seat: { host: true, clientId: null },
    registry: JSON.stringify(gameIds),
    lastSeq: 0,
    synced: true,
    hasSyncedState: true,
    at: 100,
    queue: [{ command, events: [event] }],
    frame: { v: 1, kind: 'committed', entries: [{ seq: 1, event }] },
  };
  const reply = new Promise<unknown>((resolve, reject) => {
    entry({
      listen(receive) {
        receive({ kind: 'ask', id: 1, data: structuredClone(data) });
      },
      post(value) {
        if (
          typeof value === 'object' &&
          value &&
          'kind' in value &&
          value.kind !== 'ready'
        )
          resolve(structuredClone(value));
      },
      close: () => reject(new Error('unexpected actor stop')),
    });
  });
  expect(await reply).toMatchObject({
    kind: 'result',
    data: {
      committed: [[[CounterRoomAttr.count.key], 1]],
      overlay: {
        display: [[[CounterRoomAttr.count.key], 2]],
        predictions: [],
        effects: [],
      },
    },
  });
});
