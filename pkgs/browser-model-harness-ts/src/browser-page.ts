import type { Browser } from './browser';
import { basicGlobals, navigatorFor } from './browser-globals';
import type { BrowserThread } from './browser-thread';
import { startThread } from './browser-thread';
import type { SharedWorkers } from './browser-workers';
import { workerConstructorFor } from './browser-workers';
import { createPageEvents } from './page-events';
import type { BrowserGlobals } from './scripts';
import type { AreaStore, SimulatedArea } from './storage-areas';

const HIDDEN_TIMERS_MS = 1_000;

export type ModelPage = {
  readonly thread: BrowserThread;
  readonly globals: BrowserGlobals;
  readonly start: () => void;
  readonly setHidden: (isHidden: boolean) => void;
  readonly leave: (how: { readonly toReturn: boolean }) => 'kept' | 'ended';
  readonly comeBack: () => void;
  readonly freeze: (what?: 'timers' | 'everything') => void;
  readonly thaw: (isHidden: boolean) => void;
};

function refusingAreas(
  { troubles }: Browser,
  areas: Readonly<Record<'localStorage' | 'sessionStorage', SimulatedArea>>
): object {
  const reach = (area: SimulatedArea) => (): SimulatedArea => {
    if (troubles.areasAreRefused)
      throw new DOMException('storage is not allowed', 'SecurityError');
    return area;
  };
  return Object.defineProperties(
    {},
    {
      localStorage: { enumerable: true, get: reach(areas.localStorage) },
      sessionStorage: { enumerable: true, get: reach(areas.sessionStorage) },
    }
  );
}

export function openPage(
  browser: Browser,
  sharedWorkers: SharedWorkers,
  how: {
    readonly name: string;
    readonly isHidden: boolean;
    readonly tabArea: AreaStore;
    readonly reload: () => void;
  }
): ModelPage {
  const { kind, locks, channels, deviceArea, host } = browser;
  const thread = startThread(host, how.name);
  const onWindow = createPageEvents(host.report);
  const onDocument = createPageEvents(host.report);
  const view = { isHidden: how.isHidden };
  const alignTimers = (): void =>
    thread.timers.alignTo(view.isHidden ? HIDDEN_TIMERS_MS : 1);
  const location = {
    href: 'https://app.example/',
    protocol: 'https:',
    reload: how.reload,
  };
  const document = {
    ...onDocument.target,
    get visibilityState() {
      return view.isHidden ? 'hidden' : 'visible';
    },
    get hidden() {
      return view.isHidden;
    },
    ...(kind.announcesFreezing ? { onfreeze: null } : {}),
    defaultView: { ...onWindow.target, location },
  };
  const reader = {
    thread,
    hear: (event: object) => onWindow.tell('storage', event),
  };
  const areas = {
    localStorage: deviceArea.openFor(reader),
    sessionStorage: how.tabArea.openFor(reader),
  };
  const setHidden = (isHidden: boolean): void => {
    if (view.isHidden === isHidden) return;
    view.isHidden = isHidden;
    alignTimers();
    onDocument.tell('visibilitychange');
  };
  const isKept = (): boolean =>
    kind.keepsPages &&
    (kind.keepsLocksOfKeptPages || locks.heldBy(thread).length === 0);
  const announce = (what: 'freeze' | 'resume'): void => {
    if (kind.announcesFreezing) onDocument.tell(what);
  };
  alignTimers();
  return {
    thread,
    start: () => onWindow.tell('pageshow', { persisted: false }),
    globals: {
      ...basicGlobals(browser, thread),
      BroadcastChannel: channels.constructorFor(thread),
      Worker: workerConstructorFor(browser, thread),
      ...(kind.hasSharedWorkers
        ? { SharedWorker: sharedWorkers.constructorFor(thread) }
        : {}),
      document,
      location,
      navigator: navigatorFor(browser, thread),
      window: { ...onWindow.target, document, location },
      own: Object.defineProperties(
        refusingAreas(browser, areas),
        Object.getOwnPropertyDescriptors(onWindow.target)
      ),
    },
    setHidden,
    leave: ({ toReturn }) => {
      const persisted = toReturn && isKept();
      onWindow.tell(
        'pagehide',
        { persisted },
        kind.cutsOffLeavingPages && !toReturn
          ? thread.untilItTouches
          : undefined
      );
      setHidden(true);
      if (persisted) {
        announce('freeze');
        thread.freeze();
        return 'kept';
      }
      thread.end();
      return 'ended';
    },
    comeBack: () =>
      thread.thaw(() => {
        announce('resume');
        setHidden(false);
        onWindow.tell('pageshow', { persisted: true });
      }),
    freeze: (what) => {
      announce('freeze');
      thread.freeze(what);
    },
    thaw: (isHidden) =>
      thread.thaw(() => {
        announce('resume');
        setHidden(isHidden);
      }),
  };
}
