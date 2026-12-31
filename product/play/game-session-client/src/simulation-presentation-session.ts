import { DisplayRhythm } from '@platform/clock-shared/display-beat';
import type { Clock, Timers } from '@platform/clock-shared/types';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import {
  type FrameScheduler,
  type LivePosition,
  observeLivePosition,
  type PresentationVisibility,
} from '@product/game-sensory-client/live-position';
import { SimulationDispatch } from '@product/game-simulation-shared/simulation-dispatch';
import { RequestSimulationSnapshot } from '@product/game-simulation-shared/simulation-messages';
import { SimulationReplica } from '@product/game-simulation-shared/simulation-replica';
import type { SimulationOrigin } from '@product/game-simulation-shared/simulation-replica-origin';

type Signal = Parameters<SimulationReplica['receive']>[0];
export type SimulationPresentation = LivePosition;

type Synced = { generation: string | undefined; ready: boolean };

type PresentationOptions = {
  readonly gameId?: string;
  readonly simulation: RegisteredSimulation;
  readonly clock: Clock;
  readonly timers?: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
  readonly frames?: FrameScheduler;
  readonly visibility?: PresentationVisibility;
  readonly framed?: (intervalMs: number, workMs: number) => void;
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
  refresh: () => void,
  dispatch: SimulationDispatch
) {
  let previous: SimulationPresentation | undefined;
  const rhythm = new DisplayRhythm(options.clock);
  dispatch.setVisible(options.visibility?.isVisible() ?? true);
  return observeLivePosition({
    frames: options.frames,
    ...(options.visibility !== undefined && { visibility: options.visibility }),
    ...(options.timers !== undefined && { timers: options.timers }),
    ...(options.framed !== undefined && {
      framed: options.framed,
      now: options.frames?.monotonicNow ?? (() => options.clock.now()),
    }),
    playing: (shown) =>
      !shown.paused &&
      !shown.stale &&
      !options.watching() &&
      (options.seated?.() ?? true),
    continuous: (shown) => !shown.paused && !shown.stale,
    wakeAfterMs: () =>
      Math.min(
        dispatch.healthCheckInMs(),
        previous?.stale ? Infinity : Math.max(0, replica.freshForMs() + 1)
      ),
    refresh,
    release: () => {
      dispatch.setVisible(false);
      replica.release();
    },
    changed: (next) => {
      if (previous === next) return;
      previous = next;
      options.changed(next);
    },
    sample: (at) => {
      const seenAt = rhythm.note(at);
      dispatch.setVisible(true);
      dispatch.checkHealth();
      const stale = !options.isReady() || replica.isStale();
      if (!stale) replica.pump();
      const position = stale
        ? (previous?.position ?? null)
        : dispatch.samplePosition(seenAt, rhythm.beat());
      const paused = stale || replica.isPaused();
      if (
        previous &&
        previous.stale === stale &&
        previous.paused === paused &&
        previous.position === position
      )
        return previous;
      return { position, paused, stale };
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
  let wakeLoop: () => void = () => {};
  const wake = () => wakeLoop();
  const replica = new SimulationReplica({
    wake,
    simulation: options.simulation,
    clock: options.clock,
    send: (message): string | null => dispatch.send(message),
    measure: options.measure,
    ...(options.origin === undefined ? {} : { origin: options.origin }),
    ...(options.onDevice === undefined ? {} : { onDevice: options.onDevice }),
    watching: options.watching,
  });
  const dispatch = new SimulationDispatch({ ...options, wake }, replica);
  const unsubscribe = options.subscribeSignal((message) => {
    dispatch.receive(message);
    wakeLoop();
  });
  const synced: Synced = {
    generation: options.generation(),
    ready: options.isReady(),
  };
  const refresh = () => {
    const generation = options.generation();
    if (generation === undefined || !options.isReady()) {
      wakeLoop();
      return;
    }
    synced.generation = generation;
    synced.ready = true;
    dispatch.reset();
    replica.resynchronize();
    options.send(RequestSimulationSnapshot({ version: 1 }));
    dispatch.warm();
    wakeLoop();
  };
  const unsubscribeRoom = subscribeSimulationRoom(
    options,
    { replica, synced, dispatch },
    refresh,
    wake
  );
  const frames = startPresentationLoop(options, replica, refresh, dispatch);
  wakeLoop = frames.wake;
  return {
    replica,
    refresh,
    dispose: () => {
      frames();
      unsubscribe();
      unsubscribeRoom();
      dispatch.reset();
      replica.reset();
    },
  };
}

function subscribeSimulationRoom(
  options: PresentationOptions,
  view: {
    readonly replica: SimulationReplica;
    readonly synced: Synced;
    readonly dispatch: SimulationDispatch;
  },
  refresh: () => void,
  wake: () => void
): () => void {
  const { replica, synced, dispatch } = view;
  return options.subscribeRoom(() => {
    const generation = options.generation();
    const ready = options.isReady();
    const invalidated =
      synced.generation !== generation || synced.ready !== ready;
    synced.generation = generation;
    synced.ready = ready;
    if (!ready || generation === undefined) {
      dispatch.reset();
      replica.reset();
    } else if (invalidated || replica.isStale()) refresh();
    wake();
  });
}
