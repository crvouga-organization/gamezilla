import { RequestSimulationSnapshot } from '@product/game-simulation-shared/simulation-messages';
import { SimulationReplica } from '@product/game-simulation-shared/simulation-replica';
import type { SimulationOrigin } from '@product/game-simulation-shared/simulation-replica-origin';
import type { Clock } from '@platform/clock-shared/types';
import {
  type FrameScheduler,
  type LivePosition,
  observeLivePosition,
  type PresentationVisibility,
} from '@platform/game-sensory-client/live-position';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';

type Signal = Parameters<SimulationReplica['receive']>[0];
export type SimulationPresentation = LivePosition;

type Synced = { generation: string | undefined; ready: boolean };

type PresentationOptions = {
  readonly simulation: RegisteredSimulation;
  readonly clock: Clock;
  readonly frames?: FrameScheduler;
  readonly visibility?: PresentationVisibility;
  readonly framed?: (intervalMs: number) => void;
  readonly generation: () => string | undefined;
  readonly origin?: () => SimulationOrigin;
  readonly onDevice?: boolean;
  readonly watching: () => boolean;
  readonly seated?: () => boolean;
  readonly isReady: () => boolean;
  readonly send: (message: Signal) => string | null;
  readonly subscribeSignal: (receive: (message: Signal) => void) => () => void;
  readonly accepted?: ((message: Signal) => void) | undefined;
  readonly subscribeRoom: (changed: () => void) => () => void;
  readonly measure: ConstructorParameters<
    typeof SimulationReplica
  >[0]['measure'];
  readonly changed: (view: SimulationPresentation) => void;
};

function startPresentationLoop(
  options: PresentationOptions,
  replica: SimulationReplica,
  refresh: () => void
): () => void {
  let position: string | null = null;
  let encoded: unknown = null;
  return observeLivePosition({
    frames: options.frames,
    ...(options.visibility !== undefined && { visibility: options.visibility }),
    ...(options.framed !== undefined && { framed: options.framed }),
    playing: (shown) =>
      !shown.paused &&
      !shown.stale &&
      !options.watching() &&
      (options.seated?.() ?? true),
    refresh,
    release: () => replica.release(),
    changed: options.changed,
    sample: () => {
      const stale = !options.isReady() || replica.isStale();
      if (!stale) {
        replica.pump();
        const state = replica.sample();
        if (state !== null && state !== encoded) {
          encoded = state;
          position = options.simulation.codec.encode(state);
        }
      }
      return {
        position,
        paused: stale || replica.isPaused(),
        stale,
      };
    },
  });
}

export function samePresentation(
  a: SimulationPresentation,
  b: SimulationPresentation
): boolean {
  return (
    a.position === b.position && a.paused === b.paused && a.stale === b.stale
  );
}

export function connectSimulationPresentation(options: PresentationOptions) {
  const replica = new SimulationReplica({
    simulation: options.simulation,
    clock: options.clock,
    send: options.send,
    measure: options.measure,
    ...(options.origin === undefined ? {} : { origin: options.origin }),
    ...(options.onDevice === undefined ? {} : { onDevice: options.onDevice }),
    watching: options.watching,
  });
  const unsubscribe = options.subscribeSignal((message) => {
    const generation = options.generation();
    if (
      options.isReady() &&
      generation !== undefined &&
      replica.receive(message, generation)
    )
      options.accepted?.(message);
  });
  const synced: Synced = {
    generation: options.generation(),
    ready: options.isReady(),
  };
  const refresh = () => {
    const generation = options.generation();
    if (generation === undefined || !options.isReady()) return;
    synced.generation = generation;
    synced.ready = true;
    replica.resynchronize();
    options.send(RequestSimulationSnapshot({ version: 1 }));
  };
  const unsubscribeRoom = subscribeSimulationRoom(
    options,
    { replica, synced },
    refresh
  );
  const stopFrames = startPresentationLoop(options, replica, refresh);
  return {
    replica,
    refresh,
    dispose: () => {
      stopFrames();
      unsubscribe();
      unsubscribeRoom();
      replica.reset();
    },
  };
}

function subscribeSimulationRoom(
  options: PresentationOptions,
  view: { readonly replica: SimulationReplica; readonly synced: Synced },
  refresh: () => void
): () => void {
  const { replica, synced } = view;
  return options.subscribeRoom(() => {
    const generation = options.generation();
    const ready = options.isReady();
    const invalidated =
      synced.generation !== generation || synced.ready !== ready;
    synced.generation = generation;
    synced.ready = ready;
    if (!ready || generation === undefined) replica.reset();
    else if (invalidated || replica.isStale()) refresh();
  });
}
