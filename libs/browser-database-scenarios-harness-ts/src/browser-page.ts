import type { Timers } from '@pkgs/clock-shared-ts/types';
import type { Browser, Tampering } from './browser';
import type { BrowserThread } from './browser-thread';
import { startThread } from './browser-thread';
import type { SharedWorkers } from './browser-workers';
import { basicGlobals, databaseWorkerFor } from './browser-workers';
import type { startPage } from './page-script';

export const DATABASE = 'app';

type Listener = (event: object) => void;

export type Page = {
  readonly thread: BrowserThread;
  readonly app: ReturnType<typeof startPage>;
  readonly tellWindow: (type: string, event?: object) => void;
  readonly tellDocument: (type: string) => void;
  readonly setHidden: (isHidden: boolean) => void;
};

function createListeners() {
  const listeners = new Map<string, Listener[]>();
  return {
    addEventListener: (type: string, listener: Listener): void => {
      listeners.set(type, [...(listeners.get(type) ?? []), listener]);
    },
    tell: (type: string, event: object = {}): void => {
      for (const listener of listeners.get(type) ?? []) listener(event);
    },
  };
}

const HIDDEN_TIMERS_MS = 1_000;
const SHORTEST_INTERVAL_MS = 4;

function timersFor(
  { timers }: BrowserThread,
  { pauseOf, stopsTimers }: Tampering
): Timers {
  const setTimeout: Timers['setTimeout'] = (run, ms) =>
    timers.setTimeout(run, pauseOf(ms));
  const setInterval: Timers['setInterval'] = (run, ms) =>
    timers.setInterval(run, Math.max(SHORTEST_INTERVAL_MS, pauseOf(ms)));
  return stopsTimers
    ? { ...timers, setTimeout, setInterval }
    : {
        ...timers,
        setTimeout,
        setInterval,
        clearTimeout: () => undefined,
        clearInterval: () => undefined,
      };
}

export function loadPage(
  browser: Browser,
  sharedWorkers: SharedWorkers,
  how: {
    readonly name: string;
    readonly isHidden: boolean;
    readonly reload: () => void;
  }
): Page {
  const { kind, scripts, locks, channels, files, tampering } = browser;
  const thread = startThread(browser.host, how.name);
  const onWindow = createListeners();
  const onDocument = createListeners();
  const document = {
    visibilityState: how.isHidden ? 'hidden' : 'visible',
    addEventListener: onDocument.addEventListener,
    ...(kind.announcesFreezing ? { onfreeze: null } : {}),
  };
  const location = {
    href: 'https://app.example/',
    protocol: 'https:',
    reload: how.reload,
  };
  const start = scripts.page({
    ...basicGlobals(browser),
    BroadcastChannel: channels.constructorFor(thread),
    Worker: databaseWorkerFor(browser, thread),
    ...(kind.hasSharedWorkers
      ? { SharedWorker: sharedWorkers.constructorFor(thread) }
      : {}),
    document,
    location,
    navigator: {
      locks: locks.managerFor(thread),
      storage: files.storageFor(thread),
    },
    window: { addEventListener: onWindow.addEventListener, document, location },
  });
  return {
    thread,
    app: start(DATABASE, timersFor(thread, tampering)),
    tellWindow: onWindow.tell,
    tellDocument: onDocument.tell,
    setHidden: (isHidden) => {
      document.visibilityState = isHidden ? 'hidden' : 'visible';
      thread.timers.alignTo(isHidden ? HIDDEN_TIMERS_MS : 1);
      onDocument.tell('visibilitychange');
    },
  };
}
