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
const IDLE_MS = 15_000;
const PRESSURE_IDLE_MS = 2_000;
type Resource = ReturnType<typeof startWorker>;
type Failure = (error: Error) => void;
type Lease = {
  readonly connect: (name: string, port: MessagePort, fail: Failure) => void;
  readonly release: (reuse: boolean, port: MessagePort) => void;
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

function exclusiveLease(
  worker: Resource,
  release: (reuse: boolean) => void
): Lease {
  return {
    connect(name, port, fail) {
      worker.onerror = () => fail(new Error('Actor worker failed'));
      worker.onmessageerror = () =>
        fail(new Error('Actor worker startup failed'));
      try {
        worker.postMessage({ name, port }, [port]);
      } catch {
        fail(new Error('Actor worker startup failed'));
      }
    },
    release(reuse, port) {
      worker.onerror = null;
      worker.onmessageerror = null;
      if (reuse) port.postMessage(null);
      release(reuse);
    },
  };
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
    if (current) current.release(state.completed && pending === 0, port1);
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
          if (controller.signal.aborted) lease.release(false, port2);
          else {
            current = lease;
            lease.connect(name, port2, fail);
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
    idleMs: IDLE_MS,
    pressureIdleMs: PRESSURE_IDLE_MS,
    timers,
  });
}

type SharedWorkerState = {
  worker: Resource | undefined;
  idleTimer: unknown;
  constrained: boolean;
  readonly failures: Set<Failure>;
};

function createSharedWorkerRuntime(url: string, timers: Timers) {
  const state: SharedWorkerState = {
    worker: undefined,
    idleTimer: undefined,
    constrained: false,
    failures: new Set(),
  };

  function clearIdle() {
    if (state.idleTimer === undefined) return;
    timers.clearTimeout(state.idleTimer);
    state.idleTimer = undefined;
  }

  function dropWorker() {
    clearIdle();
    const current = state.worker;
    state.worker = undefined;
    if (!current) return;
    current.onerror = null;
    current.onmessageerror = null;
    current.terminate();
  }

  function scheduleIdle() {
    clearIdle();
    if (!state.worker || state.failures.size > 0) return;
    state.idleTimer = timers.setTimeout(
      dropWorker,
      state.constrained ? PRESSURE_IDLE_MS : IDLE_MS
    );
  }

  function failAll(error: Error) {
    dropWorker();
    const pending = [...state.failures];
    state.failures.clear();
    for (const notify of pending) notify(error);
  }

  function ensureWorker(): Resource {
    clearIdle();
    if (state.worker) return state.worker;
    const next = startWorker(url, 'shared');
    next.onerror = () => failAll(new Error('Actor worker failed'));
    next.onmessageerror = () =>
      failAll(new Error('Actor worker startup failed'));
    state.worker = next;
    return next;
  }

  return { state, dropWorker, scheduleIdle, ensureWorker };
}

function sharedWorkerHost(url: string, timers: Timers) {
  const { state, dropWorker, scheduleIdle, ensureWorker } =
    createSharedWorkerRuntime(url, timers);

  function acquire(): Promise<Lease> {
    let attached: Failure | undefined;
    return Promise.resolve({
      connect(name, port, fail) {
        try {
          const target = ensureWorker();
          attached = fail;
          state.failures.add(fail);
          target.postMessage({ name, port }, [port]);
        } catch {
          if (attached) state.failures.delete(attached);
          attached = undefined;
          fail(new Error('Actor worker startup failed'));
          scheduleIdle();
        }
      },
      release(_reuse, port) {
        if (attached) {
          state.failures.delete(attached);
          attached = undefined;
          port.postMessage(null);
        }
        if (state.failures.size === 0) scheduleIdle();
      },
    });
  }

  return {
    acquire,
    warm(name: string) {
      try {
        ensureWorker().postMessage({ name, warm: true });
        if (state.failures.size === 0) scheduleIdle();
      } catch {
        return;
      }
    },
    setPressure(value: boolean) {
      state.constrained = value;
      if (state.worker && state.failures.size === 0) scheduleIdle();
    },
    dispose() {
      state.failures.clear();
      dropWorker();
    },
  };
}

function openDedicatedPort(
  url: string,
  name: string,
  timers: Timers,
  session: Session
): ActorPort | null {
  try {
    const worker = startWorker(url, name);
    const acquire: Acquire = () =>
      Promise.resolve(exclusiveLease(worker, () => worker.terminate()));
    return clientPort(name, acquire, timers, session);
  } catch {
    return null;
  }
}

type BrowserActorHostOptions = {
  timeoutMs?: number;
  pooled?: ReadonlySet<string>;
  shared?: ReadonlySet<string>;
};

function warmPooledWorker(
  pool: ReturnType<typeof computationPool>,
  name: string
) {
  try {
    pool.warm((worker) => worker.postMessage({ name, warm: true }));
  } catch {
    return;
  }
}

export function browserActorHost(
  url: string,
  names: ReadonlySet<string>,
  timers: Timers,
  {
    timeoutMs = STARTUP_TIMEOUT_MS,
    pooled = new Set(),
    shared = new Set(),
  }: BrowserActorHostOptions = {}
): ActorHost & {
  dispose: () => void;
  warm: (name: string) => void;
  setPressure: (constrained: boolean) => void;
} {
  let disposed = false;
  const active = new Set<Failure>();
  const pool = computationPool(url, timers);
  const sharedHost = sharedWorkerHost(url, timers);
  const pooledAcquire: Acquire = (signal) =>
    pool
      .acquire(signal)
      .then((lease) => exclusiveLease(lease.resource, lease.release));
  const session: Session = { timeout: timeoutMs, active };
  const host: ActorHost = (name) => {
    if (
      disposed ||
      !names.has(name) ||
      !hasWorkers() ||
      typeof MessageChannel === 'undefined'
    )
      return null;
    if (pooled.has(name))
      return clientPort(name, pooledAcquire, timers, session);
    if (shared.has(name))
      return clientPort(name, sharedHost.acquire, timers, session);
    return openDedicatedPort(url, name, timers, session);
  };
  return Object.assign(host, {
    setPressure(constrained: boolean) {
      pool.setPressure(constrained);
      sharedHost.setPressure(constrained);
    },
    warm(name: string) {
      if (disposed || !names.has(name) || !hasWorkers()) return;
      if (pooled.has(name)) warmPooledWorker(pool, name);
      else if (shared.has(name)) sharedHost.warm(name);
    },
    dispose() {
      disposed = true;
      for (const fail of active) fail(new Error('Actor host disposed'));
      pool.dispose();
      sharedHost.dispose();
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
