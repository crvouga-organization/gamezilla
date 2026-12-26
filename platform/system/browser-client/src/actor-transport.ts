// @io-wall-ok platform
import type {
  ActorEntry,
  ActorHost,
  ActorPort,
} from '@platform/actor-shared/actor';
import { actorPool } from '@platform/actor-shared/actor-pool';
import { envelope } from '@platform/actor-shared/actor-protocol';
import type { Timers } from '@platform/clock-shared/types';
import { hasWorkers, startWorker } from './web-tab-workers';

const STARTUP_TIMEOUT_MS = 15_000;
const UNRESPONSIVE_MS = 60_000;
type Resource = ReturnType<typeof startWorker>;
type Lease = {
  readonly resource: Resource;
  readonly release: (reuse: boolean) => void;
};
type Acquire = (signal: AbortSignal) => Promise<Lease>;

function endpoint(port: MessagePort, dispose: () => void): ActorPort {
  return {
    post(value, transfer) {
      if (transfer) port.postMessage(value, [...transfer]);
      else port.postMessage(value);
    },
    listen(receive, fail) {
      port.onmessage = ({ data }: MessageEvent<unknown>) => {
        if (data === null) fail(new Error('Actor worker closed'));
        else receive(data);
      };
      port.onmessageerror = () =>
        fail(new Error('Actor message decoding failed'));
    },
    close() {
      dispose();
      port.close();
    },
  };
}

type Failure = (error: Error) => void;
function connect(name: string, lease: Lease, port: MessagePort, fail: Failure) {
  const worker = lease.resource;
  worker.onerror = () => fail(new Error('Actor worker failed'));
  worker.onmessageerror = () => fail(new Error('Actor worker startup failed'));
  try {
    worker.postMessage({ name, port }, [port]);
  } catch {
    fail(new Error('Actor worker startup failed'));
  }
}

function returnSlot(current: Lease, port: MessagePort, reuse: boolean) {
  current.resource.onerror = null;
  current.resource.onmessageerror = null;
  if (reuse) port.postMessage(null);
  current.release(reuse);
}

function watchdog(timers: Timers) {
  let timer: unknown;
  const clear = () => timers.clearTimeout(timer);
  function arm(ms: number, reason: string, fail: Failure) {
    clear();
    timer = timers.setTimeout(() => fail(new Error(reason)), ms);
  }
  return { clear, arm };
}

function onFailure(state: { completed: boolean }, reject: Failure): Failure {
  return (error) => {
    state.completed = false;
    reject(error);
  };
}

type Session = { timeout: number; active: Set<Failure> };
function clientPort(
  name: string,
  acquire: Acquire,
  timers: Timers,
  { timeout, active }: Session
): ActorPort {
  const { port1, port2 } = new MessageChannel();
  const controller = new AbortController();
  let current: Lease | undefined;
  const { clear, arm } = watchdog(timers);
  let pending = 0;
  const state = { ready: false, completed: false };
  let fail: Failure;
  const port = endpoint(port1, () => {
    controller.abort();
    active.delete(fail);
    clear();
    if (current) returnSlot(current, port1, state.completed && pending === 0);
    else port2.close();
  });
  return {
    ...port,
    post(data, transfer) {
      port.post(data, transfer);
      if (envelope(data)?.kind !== 'ask') return;
      pending++;
      if (pending === 1 && state.ready)
        arm(UNRESPONSIVE_MS, 'Actor worker stalled', fail);
    },
    listen(receive, reject) {
      fail = onFailure(state, reject);
      active.add(fail);
      arm(timeout, 'Actor worker startup timed out', fail);
      port.listen((data) => {
        const kind = envelope(data)?.kind;
        if (kind === 'ready') state.ready = true;
        if (kind === 'result' || kind === 'failure') {
          pending--;
          state.completed = true;
        }
        clear();
        if (pending > 0) arm(UNRESPONSIVE_MS, 'Actor worker stalled', fail);
        receive(data);
      }, fail);
      void acquire(controller.signal)
        .then((lease) => {
          if (controller.signal.aborted) lease.release(false);
          else {
            current = lease;
            connect(name, lease, port2, fail);
          }
        })
        .catch(() => fail(new Error('Actor worker unavailable')));
    },
  };
}

function computationPool(url: string, timers: Timers) {
  const cores =
    typeof navigator === 'undefined' ? 1 : navigator.hardwareConcurrency;
  return actorPool({
    open: () => startWorker(url, 'computation'),
    close: (worker) => worker.terminate(),
    limit: cores >= 6 ? 2 : 1,
    backlog: 8,
    idleMs: 15_000,
    pressureIdleMs: 2_000,
    timers,
  });
}

export function browserActorHost(
  url: string,
  names: ReadonlySet<string>,
  timers: Timers,
  {
    timeoutMs = STARTUP_TIMEOUT_MS,
    pooled = new Set(),
  }: { timeoutMs?: number; pooled?: ReadonlySet<string> } = {}
): ActorHost & {
  dispose: () => void;
  warm: (name: string) => void;
  setPressure: (constrained: boolean) => void;
} {
  let disposed = false;
  const active = new Set<Failure>();
  const pool = computationPool(url, timers);
  const host: ActorHost = (name) => {
    if (
      disposed ||
      !names.has(name) ||
      !hasWorkers() ||
      typeof MessageChannel === 'undefined'
    )
      return null;
    if (pooled.has(name))
      return clientPort(name, pool.acquire, timers, {
        timeout: timeoutMs,
        active,
      });
    try {
      const worker = startWorker(url, name);
      const acquire = () =>
        Promise.resolve({
          resource: worker,
          release: () => worker.terminate(),
        });
      return clientPort(name, acquire, timers, { timeout: timeoutMs, active });
    } catch {
      return null;
    }
  };
  return Object.assign(host, {
    setPressure: (constrained: boolean) => pool.setPressure(constrained),
    warm(name: string) {
      if (disposed || !names.has(name) || !pooled.has(name) || !hasWorkers())
        return;
      try {
        pool.warm((worker) => worker.postMessage({ name, warm: true }));
      } catch {
        return;
      }
    },
    dispose() {
      disposed = true;
      for (const fail of active) fail(new Error('Actor host disposed'));
      pool.dispose();
    },
  });
}

export function serveActorWorker(
  load: (name: string) => Promise<ActorEntry>
): void {
  globalThis.addEventListener(
    'message',
    ({
      data,
    }: MessageEvent<
      { name: string; port: MessagePort } | { name: string; warm: true }
    >) => {
      if ('warm' in data) {
        void load(data.name).catch(() => undefined);
        return;
      }
      const port = endpoint(data.port, () => data.port.postMessage(null));
      void load(data.name)
        .then((entry) => entry(port))
        .catch(port.close);
    }
  );
}
export function actorName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1, -'.actor.ts'.length);
}
