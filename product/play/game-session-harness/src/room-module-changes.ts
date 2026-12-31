import { present } from '@platform/assert-shared/present';
import type { Message } from '@platform/message-shared/message';
import type {
  LiveRoomPorts,
  LiveRoomRuntime,
} from '@platform/room-shared/runtime';
import type { RoomState } from '@platform/room-shared/types';
import type { SimulationSnapshotPayload } from '@product/game-simulation-shared/simulation-messages';
import { SimulationStateChanged } from '@product/game-simulation-shared/simulation-messages';
import type { simulationRoomFixture } from './simulation-room-fixture';
import type { connectSimulationRoomFixture } from './simulation-room-presentation';

export type SimulationRoomModule = ReturnType<typeof simulationRoomFixture>;

export type SimulationRoomParts = {
  readonly module?: (production: SimulationRoomModule) => SimulationRoomModule;
  readonly connect?: typeof connectSimulationRoomFixture;
};

type Runtime = LiveRoomRuntime<RoomState, Message, string>;
type StartRuntime = NonNullable<SimulationRoomModule['live']>['start'];

export function withRuntime(
  module: SimulationRoomModule,
  change: (start: StartRuntime) => StartRuntime
): SimulationRoomModule {
  const { start } = present(module.live, 'a live game runs in its room');
  return { ...module, live: { start: change(start) } };
}

export function withPorts(
  module: SimulationRoomModule,
  change: (ports: LiveRoomPorts) => Partial<LiveRoomPorts>
): SimulationRoomModule {
  return withRuntime(
    module,
    (start) => (ports) => start({ ...ports, ...change(ports) })
  );
}

export function withSnapshots(
  module: SimulationRoomModule,
  change: (snapshot: SimulationSnapshotPayload) => SimulationSnapshotPayload
): SimulationRoomModule {
  return withPorts(module, ({ broadcast }) => ({
    broadcast: (payload, audience) =>
      broadcast(
        SimulationStateChanged.is(payload)
          ? SimulationStateChanged(change(payload.payload))
          : payload,
        audience
      ),
  }));
}

export function passingOn(runtime: Runtime): Required<Runtime> {
  return {
    recoverCommand: (state, payload) =>
      runtime.recoverCommand?.(state, payload) ?? null,
    projectState: (state) => runtime.projectState?.(state) ?? state,
    receiveSignal: (signal, identity, actor) =>
      runtime.receiveSignal(signal, identity, actor),
    stateChanged: (state) => runtime.stateChanged(state),
    presenceChanged: (actors) => runtime.presenceChanged?.(actors),
    dispose: () => runtime.dispose(),
  };
}
