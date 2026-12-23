import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Browser } from './browser';
import type { BrowserThread } from './browser-thread';
import { startThread } from './browser-thread';
import type { MessageEnd } from './messages';
import { connectPorts } from './messages';

const START_MS = 4;
const LOAD_ERROR = { message: 'The script could not be loaded' };
const MOST_STARTS = 40;
const MOST_SPARE = 8;

export const SPINNING = `more than ${String(MOST_STARTS)} workers were started within one second`;

const QUIET_CONSOLE = {
  debug: () => undefined,
  error: () => undefined,
  info: () => undefined,
  log: () => undefined,
  warn: () => undefined,
};

const STORAGE_CLASSES = {
  FileSystemDirectoryHandle: { prototype: {} },
  FileSystemFileHandle: { prototype: { createSyncAccessHandle: true } },
  FileSystemHandle: { prototype: {} },
};

type Failed = ((event: typeof LOAD_ERROR) => void) | null;

function dateAt(now: () => number) {
  function SimulatedDate(): Date {
    return new Date(now());
  }
  SimulatedDate.now = now;
  return SimulatedDate;
}

export function basicGlobals({ host }: Browser) {
  const { clock, random, createId } = host.session.ports;
  const seededMath: object = Object.create(Math, {
    random: { value: random },
  });
  return {
    Date: dateAt(() => clock.now()),
    Math: seededMath,
    console: QUIET_CONSOLE,
    crypto: {
      randomUUID: createId,
      getRandomValues: (view: Uint8Array) =>
        view.fill(Math.floor(random() * 256)),
    },
  };
}

function handlerOf(scope: object, name: string, event: object): void {
  const handler: unknown = Reflect.get(scope, name);
  if (typeof handler === 'function') Reflect.apply(handler, scope, [event]);
}

function isSpinning({ host, workerStarts }: Browser): boolean {
  if (workerStarts.length > MOST_STARTS) return true;
  const now = host.session.ports.clock.now();
  const recent = workerStarts.filter((at) => at > now - 1_000);
  workerStarts.splice(0, workerStarts.length, ...recent, now);
  if (workerStarts.length <= MOST_STARTS) return false;
  host.report(SPINNING);
  return true;
}

const spareMemories: WebAssembly.Memory[] = [];

function memoryFor(thread: BrowserThread, how: WebAssembly.MemoryDescriptor) {
  const memory = spareMemories.pop() ?? new WebAssembly.Memory(how);
  const { byteLength } = memory.buffer;
  thread.onEnd(() => {
    const hasGrown = memory.buffer.byteLength > byteLength;
    if (hasGrown || spareMemories.length >= MOST_SPARE) return;
    new Uint8Array(memory.buffer, 0, byteLength).fill(0);
    spareMemories.push(memory);
  });
  return memory;
}

function runDatabaseScript(
  browser: Browser,
  thread: BrowserThread,
  inside: MessageEnd
): void {
  const { scripts, files, locks } = browser;
  const { scope } = scripts.databaseWorker({
    ...basicGlobals(browser),
    ...STORAGE_CLASSES,
    WorkerGlobalScope: {},
    WebAssembly: {
      Instance: WebAssembly.Instance,
      Memory: new Proxy(WebAssembly.Memory, {
        construct: (_, [how]) => memoryFor(thread, how),
      }),
      Module: WebAssembly.Module,
      RuntimeError: WebAssembly.RuntimeError,
      Table: WebAssembly.Table,
      instantiateStreaming: async (
        _response: unknown,
        imports: WebAssembly.Imports
      ) => ({
        instance: new WebAssembly.Instance(scripts.database, imports),
      }),
    },
    fetch: () => undefined,
    location: { href: 'https://app.example/sql-workers/sqlite-worker.js' },
    navigator: {
      locks: locks.managerFor(thread),
      storage: files.storageFor(thread),
    },
    own: {
      addEventListener: () => undefined,
      onmessage: null,
      postMessage: inside.postMessage,
    },
  });
  inside.onmessage = (event) => handlerOf(scope, 'onmessage', event);
  inside.start();
}

type DatabaseWorker = Pick<MessageEnd, 'onmessage' | 'postMessage'> & {
  onerror: Failed;
  readonly terminate: () => void;
};

export function databaseWorkerFor(browser: Browser, page: BrowserThread) {
  const { host, troubles, tampering, databaseWorkers } = browser;
  function StartedWorker(): DatabaseWorker {
    const thread = startThread(host, `${page.name} database worker`, page);
    databaseWorkers.set(thread, page);
    thread.onEnd(() => databaseWorkers.delete(thread));
    const [outside, inside] = connectPorts(page, thread, {
      announcesClosing: false,
      toFirst: tampering.fromDatabaseWorker,
      toSecond: tampering.toDatabaseWorker,
    });
    const worker: DatabaseWorker = {
      onmessage: null,
      onerror: null,
      postMessage: outside.postMessage,
      terminate: () => {
        if (!tampering.endsWorkers) return;
        outside.close();
        thread.end();
      },
    };
    outside.onmessage = (event) => worker.onmessage?.(event);
    outside.start();
    if (isSpinning(browser)) return worker;
    const isBroken = troubles.failingDatabaseWorkers > 0;
    if (isBroken) troubles.failingDatabaseWorkers -= 1;
    thread.later(() => {
      if (!isBroken) return runDatabaseScript(browser, thread, inside);
      page.later(() => worker.onerror?.(LOAD_ERROR));
      thread.end();
    }, START_MS);
    return worker;
  }
  return StartedWorker;
}

type RunningWorker = {
  readonly thread: BrowserThread;
  readonly pages: Set<BrowserThread>;
  readonly broken: (() => void)[];
  scope: object | null;
};

type SharedWorker = { readonly port: MessageEnd; onerror: Failed };

export type SharedWorkers = {
  readonly constructorFor: (
    page: BrowserThread
  ) => (url: string, how: { readonly name: string }) => SharedWorker;
  readonly threads: () => readonly BrowserThread[];
};

function runSharedScript(browser: Browser, thread: BrowserThread): object {
  const { timers } = thread;
  const { scope } = browser.scripts.sharedWorker({
    ...basicGlobals(browser),
    navigator: { locks: browser.locks.managerFor(thread) },
    own: {
      addEventListener: () => undefined,
      clearTimeout: timers.clearTimeout,
      onconnect: null,
      setInterval: timers.setInterval,
      setTimeout: timers.setTimeout,
    },
  });
  return scope;
}

type Running = Map<string, RunningWorker>;

function launch(
  browser: Browser,
  running: Running,
  name: string
): RunningWorker {
  const { host, troubles } = browser;
  const thread = startThread(host, `shared worker ${name}`);
  const worker: RunningWorker = {
    thread,
    pages: new Set(),
    broken: [],
    scope: null,
  };
  const isBroken = troubles.failingSharedWorkers > 0;
  if (isBroken) troubles.failingSharedWorkers -= 1;
  running.set(name, worker);
  thread.onEnd(() => {
    if (running.get(name) === worker) running.delete(name);
  });
  thread.later(() => {
    if (isBroken) {
      for (const tell of worker.broken) tell();
      thread.end();
    } else worker.scope = runSharedScript(browser, thread);
  }, START_MS);
  return worker;
}

function join(
  { kind, tampering }: Browser,
  page: BrowserThread,
  worker: RunningWorker
): SharedWorker {
  const { thread, pages, broken } = worker;
  const [outside, inside] = connectPorts(page, thread, {
    announcesClosing: kind.announcesClosing,
    toFirst: tampering.toTab,
    toSecond: tampering.toSharedWorker,
  });
  const joined: SharedWorker = { port: outside, onerror: null };
  pages.add(page);
  broken.push(() => page.later(() => joined.onerror?.(LOAD_ERROR)));
  page.onEnd(() => {
    pages.delete(page);
    if (pages.size === 0) thread.end();
  });
  thread.later(() => {
    assert.ok(worker.scope !== null, 'a shared worker connects after it ran');
    handlerOf(worker.scope, 'onconnect', { ports: [inside] });
  }, START_MS);
  return joined;
}

export function createSharedWorkers(browser: Browser): SharedWorkers {
  const running: Running = new Map();
  return {
    constructorFor: (page) => {
      function JoinedWorker(
        _url: string,
        { name }: { readonly name: string }
      ): SharedWorker {
        const worker = running.get(name) ?? launch(browser, running, name);
        return join(browser, page, worker);
      }
      return JoinedWorker;
    },
    threads: () => [...running.values()].map(({ thread }) => thread),
  };
}
