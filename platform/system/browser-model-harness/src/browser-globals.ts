import type { Browser } from './browser';
import type { BrowserThread } from './browser-thread';

const SHORTEST_INTERVAL_MS = 4;

const QUIET_CONSOLE = {
  debug: () => undefined,
  error: () => undefined,
  info: () => undefined,
  log: () => undefined,
  warn: () => undefined,
};

function dateAt(now: () => number) {
  function SimulatedDate(): Date {
    return new Date(now());
  }
  SimulatedDate.now = now;
  return SimulatedDate;
}

export function timersOf(
  { tampering }: Browser,
  { timers }: BrowserThread
): Pick<
  BrowserThread['timers'],
  'setTimeout' | 'setInterval' | 'clearTimeout' | 'clearInterval'
> {
  const { pauseOf, stopsTimers } = tampering;
  const nothing = (): void => undefined;
  return {
    setTimeout: (run, ms = 0) => timers.setTimeout(run, pauseOf(ms)),
    setInterval: (run, ms = 0) =>
      timers.setInterval(run, Math.max(SHORTEST_INTERVAL_MS, pauseOf(ms))),
    clearTimeout: stopsTimers ? timers.clearTimeout : nothing,
    clearInterval: stopsTimers ? timers.clearInterval : nothing,
  };
}

export function basicGlobals(browser: Browser, thread: BrowserThread) {
  const { clock, random, createId } = browser.host.session.ports;
  const seededMath: object = Object.create(Math, {
    random: { value: random },
  });
  return {
    ...timersOf(browser, thread),
    Date: dateAt(() => clock.now()),
    Math: seededMath,
    console: QUIET_CONSOLE,
    performance: { now: () => clock.now() },
    crypto: {
      randomUUID: createId,
      getRandomValues: (view: Uint8Array) =>
        view.fill(Math.floor(random() * 256)),
    },
  };
}

export function navigatorFor(
  { kind, files, locks }: Browser,
  thread: BrowserThread
) {
  return {
    locks: locks.managerFor(thread),
    ...(kind.hasOriginFiles ? { storage: files.storageFor(thread) } : {}),
  };
}
