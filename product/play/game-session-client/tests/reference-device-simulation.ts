import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { OFFLINE_STATUS } from '@platform/room-client/room-client';
import type { RoomActor, RoomState } from '@platform/room-shared/types';
import type { connectRoomSimulation } from '@product/game-session-client/room-simulation-session';
import {
  type GameSession,
  GameSessionsAttr,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { SpaceDeviceControlAttr } from '@product/spaces-shared/space-device-control';
import { raceGame } from './reference-race-game';
import { SimulationDevice } from './reference-simulation-device';

type Options = Parameters<typeof connectRoomSimulation>[0];
type Message = Parameters<Options['room']['live']['send']>[0];

export class DeviceSimulation {
  readonly time = createHarnessClock();
  readonly clock = this.time.clock;
  readonly timers = this.time.timers;
  readonly game: GameSession = {
    ...newGameSession({
      id: 'race',
      creator: 'alice',
      position: raceGame.registration.rules.initial(),
    }),
    black: { kind: 'local', person: '' },
    ready: ['white', 'black'],
    status: 'active',
  };
  status = { ...OFFLINE_STATUS, isSynced: true, isConnected: true };
  state: RoomState = {
    ...GameSessionsAttr({ current: this.game, history: [] }),

    ...SpaceDeviceControlAttr.controls({
      alice: { clientId: 'first', token: 'first-1' },
    }),
  };
  roster: readonly RoomActor[] = [];
  readonly changed = new Set<() => void>();
  readonly receivers = new Set<(message: Message) => void>();
  readonly errors: unknown[] = [];
  private sequence = 0;
  nextId = () => `message-${++this.sequence}`;
  notify() {
    for (const listener of [...this.changed]) listener();
  }
  emit(message: Message) {
    for (const receive of [...this.receivers]) receive(message);
  }
  device(clientId: string) {
    this.roster = [...this.roster, { id: 'alice', clientId }];
    this.notify();
    return new SimulationDevice(this, clientId);
  }
  current() {
    return GameSessionsAttr.from(this.state).current;
  }
  transfer(clientId: string, token: string) {
    this.state = {
      ...this.state,
      ...SpaceDeviceControlAttr.controls({ alice: { clientId, token } }),
    };
    this.notify();
  }
  sync(synced: boolean) {
    this.status = { ...this.status, isSynced: synced };
    this.notify();
  }
  async settle() {
    for (let turn = 0; turn < 100; turn++) await Promise.resolve();
  }
}

export function deviceSimulation() {
  return new DeviceSimulation();
}
