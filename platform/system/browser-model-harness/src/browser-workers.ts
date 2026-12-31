import { assert } from '@platform/assert-shared/singleton';
import type { Browser } from './browser';
import { basicGlobals, navigatorFor } from './browser-globals';
import type { BrowserThread } from './browser-thread';
import { startThread } from './browser-thread';
import type { MessageEnd } from './messages';
import { connectPorts } from './messages';
import type { Arrivals } from './pace';
import { inOrder } from './pace';
import type { BrowserGlobals } from './scripts';

const LOAD_ERROR = {
  message: 'The script could not be loaded',
  preventDefault: () => undefined,
};
const MOST_STARTS = 40;
const MOST_STARTS_ALONE = 10;
const SECOND_MS = 1_000;

export const SPINNING = `more than ${String(MOST_STARTS)} workers were started within one second`;
export const RESTLESS = `more than ${String(MOST_STARTS_ALONE)} workers were started within one second, long after anybody did anything`;

type WorkerProgram = (globals: BrowserGlobals, thread: BrowserThread) => object;

export type WorkerPrograms = {
  readonly worker: (url: string) => WorkerProgram | undefined;
  readonly sharedWorker: (url: string) => WorkerProgram | undefined;
};

type Failed = ((event: typeof LOAD_ERROR) => void) | null;

function handlerOf(scope: object, name: string, event: object): void {
  const handler: unknown = Reflect.get(scope, name);
  if (typeof handler === 'function') Reflect.apply(handler, scope, [event]);
}

function isSpinning({ host, workerStarts, people }: Browser): boolean {
  if (workerStarts.length > MOST_STARTS) return true;
  const now = host.session.ports.clock.now();
  const recent = workerStarts.filter((at) => at > now - SECOND_MS);
  workerStarts.splice(0, workerStarts.length, ...recent, now);
  const isAlone = now - people.movedAtMs >= 2 * SECOND_MS;
  if (isAlone && workerStarts.length > MOST_STARTS_ALONE) host.report(RESTLESS);
  if (workerStarts.length <= MOST_STARTS) return false;
  host.report(SPINNING);
  return true;
}

function workerGlobals(
  browser: Browser,
  thread: BrowserThread,
  own: Readonly<Record<string, unknown>>
): BrowserGlobals {
  return {
    ...basicGlobals(browser, thread),
    navigator: navigatorFor(browser, thread),
    own: { addEventListener: () => undefined, ...own },
  };
}

type SimulatedWorker = Pick<MessageEnd, 'onmessage' | 'postMessage'> & {
  onerror: Failed;
  readonly terminate: () => void;
};

export function workerConstructorFor(browser: Browser, page: BrowserThread) {
  const { host, troubles, tampering, workers, programs, rhythm } = browser;
  function StartedWorker(url: string): SimulatedWorker {
    const thread = startThread(host, `${page.name} worker`, page);
    workers.set(thread, page);
    thread.onEnd(() => workers.delete(thread));
    const [outside, inside] = connectPorts(page, thread, {
      announcesClosing: false,
      lasts: rhythm.message,
      toFirst: tampering.fromDatabaseWorker,
      toSecond: tampering.toDatabaseWorker,
    });
    const worker: SimulatedWorker = {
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
    const program = programs.worker(String(url));
    thread.later(() => {
      if (program === undefined || troubles.databaseLoad.fails()) {
        page.later(() => worker.onerror?.(LOAD_ERROR));
        thread.end();
        return;
      }
      const scope = program(
        workerGlobals(browser, thread, {
          onmessage: null,
          postMessage: inside.postMessage,
        }),
        thread
      );
      inside.onmessage = (event) => handlerOf(scope, 'onmessage', event);
      inside.start();
    }, rhythm.start());
    return worker;
  }
  return StartedWorker;
}

type RunningWorker = {
  readonly thread: BrowserThread;
  readonly pages: Set<BrowserThread>;
  readonly broken: (() => void)[];
  readonly arrivals: Arrivals;
  scope: object | null;
};

type SharedWorker = { readonly port: MessageEnd; onerror: Failed };

export type SharedWorkers = {
  readonly constructorFor: (
    page: BrowserThread
  ) => (url: string, how: { readonly name: string }) => SharedWorker;
  readonly threads: () => readonly BrowserThread[];
};

type Running = Map<string, RunningWorker>;

function launch(
  browser: Browser,
  running: Running,
  { key, name, url }: Readonly<Record<'key' | 'name' | 'url', string>>
): RunningWorker {
  const { host, troubles, programs, rhythm } = browser;
  const thread = startThread(host, `shared worker ${name}`);
  const worker: RunningWorker = {
    thread,
    pages: new Set(),
    broken: [],
    arrivals: inOrder(thread, rhythm.start),
    scope: null,
  };
  const program = programs.sharedWorker(url);
  running.set(key, worker);
  thread.onEnd(() => {
    if (running.get(key) === worker) running.delete(key);
  });
  worker.arrivals(() => {
    if (program === undefined || troubles.sharedLoad.fails()) {
      for (const tell of worker.broken) tell();
      thread.end();
    } else
      worker.scope = program(
        workerGlobals(browser, thread, { onconnect: null }),
        thread
      );
  });
  return worker;
}

function join(
  { kind, tampering, rhythm }: Browser,
  page: BrowserThread,
  worker: RunningWorker
): SharedWorker {
  const { thread, pages, broken, arrivals } = worker;
  const [outside, inside] = connectPorts(page, thread, {
    announcesClosing: kind.announcesClosing,
    lasts: rhythm.message,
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
  arrivals(() => {
    assert.ok(worker.scope !== null, 'a shared worker connects after it ran');
    handlerOf(worker.scope, 'onconnect', { ports: [inside] });
  });
  return joined;
}

export function createSharedWorkers(browser: Browser): SharedWorkers {
  const running: Running = new Map();
  return {
    constructorFor: (page) => {
      function JoinedWorker(
        address: string,
        { name }: { readonly name: string }
      ): SharedWorker {
        const url = String(address);
        const key = `${url} ${name}`;
        const worker =
          running.get(key) ?? launch(browser, running, { key, name, url });
        return join(browser, page, worker);
      }
      return JoinedWorker;
    },
    threads: () => [...running.values()].map(({ thread }) => thread),
  };
}
