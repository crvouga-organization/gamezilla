import { actorEntry, installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { createHarnessFrames } from '@platform/clock-shared/harness-frames';
import type { RoomFaultProfile } from '@platform/room-harness/network';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import { connectRoomSimulation } from '@product/game-session-client/room-simulation-session';
import type { GameRegistration } from '@product/game-session-shared/game-definition';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import { simulationActor } from '@product/game-simulation-shared/simulation-actor';
import { simulationDeviceRoom } from './simulation-device-room';

export function connectSimulationRoomFixture(
  game: GameRegistration,
  options: Omit<
    Parameters<typeof connectRoomSimulation>[0],
    'game' | 'rules' | 'clientId'
  >
) {
  const current = GameSessionsAttr.from(options.room.state.read()).current;
  if (current === null) throw new Error('The simulation room has no game');
  return connectRoomSimulation({
    ...options,
    clientId: options.owner,
    room: simulationDeviceRoom(options.room, options.owner),
    frames: options.frames ?? createHarnessFrames(options),
    game: current,
    rules: createTurnGames([game.registration]),
  });
}

type Timers = Session['ports']['timers'];

export type RealtimeDeviceProfile = {
  readonly simulatesIn: 'worker' | 'page';
  readonly network: RoomFaultProfile;
  readonly storageMs: number;
  readonly timerLateMs: number;
  readonly messageMs: number;
  readonly workerRestsMs: number;
  readonly displayHz: number;
  readonly frameLateMs: number;
  readonly frameTimesInMs: number;
  readonly seconds: number;
};

function browserTimers(session: Session, lateMs: number): Timers {
  const { random, timers } = session.ports;
  return {
    ...timers,
    setTimeout: (fn, ms) =>
      timers.setTimeout(fn, Math.ceil(ms) + random() * lateMs),
  };
}

const WORKER_RESTS_EVERY_MS = 5_000;

function workerRests(session: Session, restsMs: number) {
  assert.inRange(
    restsMs,
    0,
    WORKER_RESTS_EVERY_MS,
    'a worker that cleans up its memory works again before the next time'
  );
  const now = () => session.scheduler.clock.now();
  const restedAt = now() - session.ports.random() * WORKER_RESTS_EVERY_MS;
  return (delayMs: number): number => {
    const due = now() + delayMs;
    const awakeForMs = (due - restedAt) % WORKER_RESTS_EVERY_MS;
    return delayMs + Math.max(0, restsMs - awakeForMs);
  };
}

function displayFrames(session: Session, profile: RealtimeDeviceProfile) {
  const { random, timers } = session.ports;
  const { displayHz, frameLateMs, frameTimesInMs } = profile;
  assert.positive(displayHz, 'display refresh rate hz must be positive');
  const interval = 1000 / displayHz;
  assert.positive(interval, 'display frame interval must be positive');
  assert.ok(
    frameLateMs < interval,
    'a frame is drawn before the display refreshes again'
  );
  const now = () => session.scheduler.clock.now();
  const openedAt = now();
  const callbacks = new Map<number, (at: number) => void>();
  const listeners = new Set<(at: number) => void>();
  let next = 0;
  let ticker: unknown = null;
  let drawing: unknown = null;
  const draw = (at: number) => {
    assert.positive(frameTimesInMs, 'frame times come in steps of some length');
    const due = [...callbacks.values()];
    callbacks.clear();
    const steps = Math.floor((at - openedAt) / frameTimesInMs);
    for (const callback of due) callback(steps * frameTimesInMs);
    for (const listener of listeners) listener(at);
  };
  const vsync = () => {
    const at = now();
    if (frameLateMs === 0) draw(at);
    else drawing = timers.setTimeout(() => draw(at), random() * frameLateMs);
  };
  const startTicking = () => {
    ticker = timers.setInterval(vsync, interval);
  };
  const phase = timers.setTimeout(startTicking, random() * interval);
  return {
    request: (callback: (at: number) => void) => {
      callbacks.set(++next, callback);
      return next;
    },
    cancel: (id: number) => {
      callbacks.delete(id);
    },
    onVsync: (listener: (at: number) => void) => listeners.add(listener),
    beforeTheNext: (act: () => void) => {
      timers.setTimeout(act, random() * (interval - frameLateMs));
    },
    stop: () => {
      timers.clearTimeout(phase);
      if (ticker !== null) timers.clearInterval(ticker);
      if (drawing !== null) timers.clearTimeout(drawing);
    },
  };
}

export function realtimeDevice(
  session: Session,
  profile: RealtimeDeviceProfile,
  simulation: RegisteredSimulation
) {
  const { clock, random } = session.ports;
  const timers = browserTimers(session, profile.timerLateMs);
  const display = displayFrames(session, profile);
  session.onDispose(display.stop);
  const afterRest = workerRests(session, profile.workerRestsMs);
  const workerTimers: Timers = {
    ...timers,
    setTimeout: (fn, ms) => timers.setTimeout(fn, afterRest(ms)),
  };
  const openWorker = (name: string) => {
    const onTheWay: (() => void)[] = [];
    const [page, worker] = localPorts((deliver) => {
      onTheWay.push(deliver);
      session.ports.timers.setTimeout(
        () => onTheWay.shift()?.(),
        afterRest(random() * profile.messageMs)
      );
    });
    actorEntry(simulationActor(name, simulation))(worker, clock, workerTimers);
    return page;
  };
  if (profile.simulatesIn === 'worker')
    session.onDispose(installActorHost(openWorker));
  return { timers, display };
}

export function slowLiveStorage<
  R extends { persistence: { save: (payload: never) => Promise<boolean> } },
>(room: R, session: Session, storageMs: number): R {
  return new Proxy(room, {
    get(target, key) {
      const value = Reflect.get(target, key, target) as unknown;
      if (key === 'persistence')
        return {
          ...room.persistence,
          save: (payload: Parameters<R['persistence']['save']>[0]) =>
            new Promise<boolean>((resolve, reject) => {
              session.ports.timers.setTimeout(() => {
                room.persistence.save(payload).then(resolve, reject);
              }, session.ports.random() * storageMs);
            }),
        };
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

export type Percentiles = {
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
  readonly count: number;
};

export function percentiles(values: readonly number[]): Percentiles {
  if (values.length === 0)
    return {
      p50: Number.NaN,
      p95: Number.NaN,
      p99: Number.NaN,
      max: Number.NaN,
      count: 0,
    };
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) =>
    present(
      sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)],
      'sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)]'
    );
  const round = (value: number) => Math.round(value * 1000) / 1000;
  return {
    p50: round(at(0.5)),
    p95: round(at(0.95)),
    p99: round(at(0.99)),
    max: round(present(sorted.at(-1), 'sorted.at(-1)')),
    count: sorted.length,
  };
}
