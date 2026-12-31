import { expect, mock, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { ClientTransport } from '@platform/room-shared/transport';
import type { AppLifecycleEvent } from '@platform/sync-engine-shared/app-lifecycle';
import {
  type MatchRoomPorts,
  openMatchRoom,
} from '@product/game-matchmaking-client/use-match-room';

function phone() {
  const listeners = new Set<(event: AppLifecycleEvent) => void>();
  return {
    lifecycle: {
      isForeground: () => true,
      isOnline: () => true,
      subscribe: (listener: (event: AppLifecycleEvent) => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    turns: (event: AppLifecycleEvent) => {
      for (const listener of [...listeners]) listener(event);
    },
  };
}

function openRoom(lifecycle: MatchRoomPorts['lifecycle']) {
  const probeLiveness = mock(() => undefined);
  const transport: ClientTransport = {
    isConnected: true,
    connect: () => undefined,
    sendJson: () => undefined,
    subscribe: () => () => undefined,
    onHandlers: () => () => undefined,
    destroy: () => undefined,
    probeLiveness,
  };
  const time = createHarnessClock();
  const close = openMatchRoom(
    ['chess-match:one', 'alice', 'install', 'https://api.example', 'client'],
    {
      prepareSignal: () => null,
      createTransport: () => transport,
      getToken: async () => null,
      clock: time.clock,
      timers: time.timers,
      createId: () => 'id',
      random: () => 0.5,
      kv: new KvImplInMemory(),
      setRoom: () => undefined,
      lifecycle,
    }
  );
  return { close, probeLiveness };
}

// regression: returning-player-stays-away
test('a matched game asks whether its connection still lives as soon as the app is back', () => {
  const device = phone();
  const room = openRoom(device.lifecycle);
  device.turns('background');
  expect(room.probeLiveness).not.toHaveBeenCalled();
  device.turns('foreground');
  expect(room.probeLiveness).toHaveBeenCalledTimes(1);
  room.close();
  device.turns('foreground');
  expect(room.probeLiveness).toHaveBeenCalledTimes(1);
});
