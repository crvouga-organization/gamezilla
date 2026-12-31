import { createHarnessFrames } from '@platform/clock-shared/harness-frames';
import { readable } from '@platform/room-client/room-client';
import type { RoomLiveState } from '@platform/room-shared/live-state';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { connectRoomSimulation } from '@product/game-session-client/room-simulation-session';
import type { SimulationPresentation } from '@product/game-session-client/simulation-presentation-session';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import { CheckpointLocalSimulation } from '@product/game-session-shared/simulation-session-state';
import { SpaceDeviceControlAttr } from '@product/spaces-shared/space-device-control';
import { raceGame } from './reference-race-game';

type Options = Parameters<typeof connectRoomSimulation>[0];
type Message = Parameters<Options['room']['live']['send']>[0];

import type { DeviceSimulation } from './reference-device-simulation';
export class SimulationDevice {
  readonly sent: Message[] = [];
  readonly commands: Message[] = [];
  readonly saved: Message[] = [];
  private loadCount = 0;
  private presentation: SimulationPresentation = {
    position: null,
    paused: true,
    stale: true,
  };
  private load = (): Promise<RoomLiveState | null> => Promise.resolve(null);
  readonly room: Options['room'];
  constructor(
    private readonly rig: DeviceSimulation,
    private readonly clientId: string
  ) {
    const watch = (listener: () => void) => {
      rig.changed.add(listener);
      return () => {
        rig.changed.delete(listener);
      };
    };
    this.room = {
      state: readable(() => rig.state, watch),
      status: readable(() => rig.status, watch),
      roster: readable(() => rig.roster, watch),
      live: {
        watch: (listener) => {
          rig.receivers.add(listener);
          return () => {
            rig.receivers.delete(listener);
          };
        },
        send: (message) => {
          this.sent.push(message);
          rig.emit(message);
          return rig.nextId();
        },
      },
      command: (message) => ({ id: this.dispatch(message), error: null }),
      persistence: {
        flush: () => Promise.resolve(),
        load: () => {
          this.loadCount++;
          return this.load();
        },
        save: (message) => {
          this.saved.push(message);
          return Promise.resolve(true);
        },
      },
    };
  }
  private dispatch(message: Message) {
    const rig = this.rig;
    if (
      SpaceDeviceControlAttr.controls.from(rig.state)['alice']?.clientId !==
      this.clientId
    )
      throw new Error('a follower attempted to commit');
    this.commands.push(message);
    if (CheckpointLocalSimulation.is(message)) {
      const games = GameSessionsAttr.from(rig.state);
      if (games.current !== null)
        rig.state = {
          ...rig.state,
          ...GameSessionsAttr({
            ...games,
            current: {
              ...games.current,
              fen: message.payload.position,
              execution: message.payload.execution,
            },
          }),
        };
      rig.notify();
    }
    return rig.nextId();
  }
  connect(rules = createTurnGames([raceGame.registration])) {
    const rig = this.rig;
    return connectRoomSimulation({
      room: this.room,
      game: rig.game,
      owner: 'alice',
      clientId: this.clientId,
      rules,
      ...rig.time,
      frames: createHarnessFrames(rig.time),
      visibility: { isVisible: () => true, subscribe: () => () => {} },
      createId: rig.nextId,
      changed: (next) => {
        this.presentation = next;
      },
      failed: (error) => {
        rig.errors.push(error);
      },
    });
  }
  loads() {
    return this.loadCount;
  }
  view() {
    return this.presentation;
  }
  delayRestore() {
    const pending = Promise.withResolvers<RoomLiveState | null>();
    this.load = () => pending.promise;
    return pending;
  }
}
