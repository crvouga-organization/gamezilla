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
  readonly comeBack: () => 'restored' | 'gone';
  readonly freeze: (
    what?: 'timers' | 'everything',
    lastMessagesMs?: number,
    onFrozen?: () => void
  ) => void;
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

function documentOf(
  kind: Browser['kind'],
  target: object,
  view: { readonly isHidden: boolean },
  defaultView: object
): object {
  return {
    ...target,
    get visibilityState() {
      return view.isHidden ? 'hidden' : 'visible';
    },
    get hidden() {
      return view.isHidden;
    },
    ...(kind.announcesFreezing ? { onfreeze: null } : {}),
    defaultView,
  };
}

function globalsOf(
  browser: Browser,
  sharedWorkers: SharedWorkers,
  thread: BrowserThread,
  page: {
    readonly document: object;
    readonly location: object;
    readonly target: object;
    readonly areas: Parameters<typeof refusingAreas>[1];
  }
): BrowserGlobals {
  const { document, location, target } = page;
  return {
    ...basicGlobals(browser, thread),
    BroadcastChannel: browser.channels.constructorFor(thread),
    Worker: workerConstructorFor(browser, thread),
    ...(browser.kind.hasSharedWorkers
      ? { SharedWorker: sharedWorkers.constructorFor(thread) }
      : {}),
    document,
    location,
    navigator: navigatorFor(browser, thread),
    window: { ...target, document, location },
    own: Object.defineProperties(
      refusingAreas(browser, page.areas),
      Object.getOwnPropertyDescriptors(target)
    ),
  };
}

type Parts = {
  readonly thread: BrowserThread;
  readonly onWindow: ReturnType<typeof createPageEvents>;
  readonly onDocument: ReturnType<typeof createPageEvents>;
  readonly view: { isHidden: boolean; isFreezing: object | null };
};

function canBeKept({ kind, locks }: Browser, thread: BrowserThread): boolean {
  return (
    kind.keepsPages && (kind.keepsLocksOfKeptPages || !locks.isUsedBy(thread))
  );
}

function stopAfter(
  lastMessagesMs: number,
  { thread, view }: Pick<Parts, 'thread' | 'view'>,
  what: Parameters<BrowserThread['freeze']>[0],
  onFrozen?: () => void
): void {
  const freezing = {};
  view.isFreezing = freezing;
  const stop = (): void => {
    if (view.isFreezing !== freezing) return;
    thread.freeze(what);
    onFrozen?.();
  };
  if (lastMessagesMs === 0) stop();
  else thread.later(stop, lastMessagesMs);
}

function lifeOf(
  browser: Browser,
  { thread, onWindow, onDocument, view }: Parts
): Omit<ModelPage, 'thread' | 'globals'> {
  const { kind } = browser;
  const alignTimers = (): void =>
    thread.timers.alignTo(view.isHidden ? HIDDEN_TIMERS_MS : 1);
  const setHidden = (isHidden: boolean): void => {
    if (view.isHidden === isHidden) return;
    view.isHidden = isHidden;
    alignTimers();
    onDocument.tell('visibilitychange');
  };
  const announce = (what: 'freeze' | 'resume'): void => {
    if (kind.announcesFreezing) onDocument.tell(what);
  };
  alignTimers();
  return {
    start: () => onWindow.tell('pageshow', { persisted: false }),
    setHidden,
    leave: ({ toReturn }) => {
      const persisted = toReturn && canBeKept(browser, thread);
      const isCutOff = kind.cutsOffLeavingPages && !toReturn;
      const around = isCutOff ? thread.untilItTouches : undefined;
      onWindow.tell('pagehide', { persisted }, around);
      setHidden(true);
      if (persisted) {
        announce('freeze');
        thread.keep();
        return 'kept';
      }
      thread.end();
      return 'ended';
    },
    comeBack: () => {
      if (thread.isOver()) return 'gone';
      thread.thaw(() => {
        announce('resume');
        setHidden(false);
        onWindow.tell('pageshow', { persisted: true });
      });
      return 'restored';
    },
    freeze: (what, lastMessagesMs = 0, onFrozen) => {
      announce('freeze');
      stopAfter(lastMessagesMs, { thread, view }, what, onFrozen);
    },
    thaw: (isHidden) => {
      view.isFreezing = null;
      thread.thaw(() => {
        announce('resume');
        setHidden(isHidden);
      });
    },
  };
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
  const { kind, deviceArea, host } = browser;
  const thread = startThread(host, how.name);
  const onWindow = createPageEvents(host.report);
  const onDocument = createPageEvents(host.report);
  const view: Parts['view'] = { isHidden: how.isHidden, isFreezing: null };
  const location = {
    href: 'https://app.example/',
    protocol: 'https:',
    reload: how.reload,
  };
  const document = documentOf(kind, onDocument.target, view, {
    ...onWindow.target,
    location,
  });
  const reader = {
    thread,
    hear: (event: object) => onWindow.tell('storage', event),
  };
  return {
    thread,
    globals: globalsOf(browser, sharedWorkers, thread, {
      document,
      location,
      target: onWindow.target,
      areas: {
        localStorage: deviceArea.openFor(reader),
        sessionStorage: how.tabArea.openFor(reader),
      },
    }),
    ...lifeOf(browser, { thread, onWindow, onDocument, view }),
  };
}
