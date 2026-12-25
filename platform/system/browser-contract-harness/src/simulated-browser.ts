import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import type {
  Browser,
  Tampering,
} from '@platform/browser-model-harness/browser';
import { openBrowser } from '@platform/browser-model-harness/browser';
import type { BrowserKind } from '@platform/browser-model-harness/browser-kinds';
import {
  CHROMIUM,
  FIREFOX,
  LINUX_WEBKIT,
} from '@platform/browser-model-harness/browser-kinds';
import type { ModelPage } from '@platform/browser-model-harness/browser-page';
import { openPage } from '@platform/browser-model-harness/browser-page';
import type { SharedWorkers } from '@platform/browser-model-harness/browser-workers';
import { createSharedWorkers } from '@platform/browser-model-harness/browser-workers';
import type { Script } from '@platform/browser-model-harness/scripts';
import { bundleScript } from '@platform/browser-model-harness/scripts';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { assertJsonValue } from '@platform/test-runtime-shared/json';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import type { ContractBrowser, ContractTab, EngineName } from './contract';

const KINDS = {
  chromium: CHROMIUM,
  firefox: FIREFOX,
  webkit: LINUX_WEBKIT,
} as const satisfies Readonly<Record<EngineName, unknown>>;
const MOST_WAITS = 5_000;

type ContractScripts = {
  readonly page: Script;
  readonly worker: Script;
  readonly sharedWorker: Script;
};

export async function bundleContractScripts(): Promise<ContractScripts> {
  const [page, worker, sharedWorker] = await Promise.all(
    ['contract-page', 'contract-worker', 'contract-shared-worker'].map((name) =>
      bundleScript(join(import.meta.dir, `${name}.ts`))
    )
  );
  return {
    page: present(page, 'page'),
    worker: present(worker, 'worker'),
    sharedWorker: present(sharedWorker, 'shared worker'),
  };
}

function oneAtATime(session: Session): (ms: number) => Promise<void> {
  const line = { last: Promise.resolve() };
  return (ms) => {
    line.last = line.last.then(() => session.advanceTime(ms));
    return line.last;
  };
}

type Running = {
  readonly advance: (ms: number) => Promise<void>;
  readonly browser: Browser;
  readonly sharedWorkers: SharedWorkers;
  readonly scripts: ContractScripts;
  readonly pages: Set<ModelPage>;
  readonly tally: { opened: number };
};

type Loaded = { readonly page: ModelPage; readonly scope: object };

async function answerIn(
  { page, scope }: Loaded,
  advance: Running['advance'],
  [step, args]: readonly [string, readonly JsonValue[]]
): Promise<JsonValue> {
  const answer = Promise.withResolvers<unknown>();
  const outcome = { isDone: false };
  const work = (): void => {
    const run: unknown = Reflect.get(scope, 'answerContract');
    if (typeof run !== 'function') throw new Error('no contract page');
    void Promise.try(() => Reflect.apply(run, undefined, [step, args]))
      .then(answer.resolve, answer.reject)
      .then(() => {
        outcome.isDone = true;
      });
  };
  if (page.thread.isFrozen()) work();
  else page.thread.later(work);
  for (let waits = 0; waits < MOST_WAITS && !outcome.isDone; waits += 1)
    await advance(1);
  if (!outcome.isDone) throw new Error(`${step} was not answered`);
  return assertJsonValue((await answer.promise) ?? null);
}

function loaderFor(
  { browser, sharedWorkers, scripts, pages, tally }: Running,
  how: { readonly hasStorage: boolean }
): () => Loaded {
  const tabArea = browser.newTabArea();
  return () => {
    tally.opened += 1;
    browser.troubles.areasAreRefused = !how.hasStorage;
    const page = openPage(browser, sharedWorkers, {
      name: `page ${String(tally.opened)}`,
      isHidden: false,
      tabArea,
      reload: () => undefined,
    });
    pages.add(page);
    page.thread.onEnd(() => pages.delete(page));
    const { scope } = scripts.page(page.globals);
    page.start();
    return { page, scope };
  };
}

function tabIn(
  running: Running,
  how: { readonly hasStorage: boolean }
): ContractTab {
  const { advance } = running;
  const load = loaderFor(running, how);
  const tab = { current: load() };
  const act = (work: (page: ModelPage) => void) => async (): Promise<void> => {
    work(tab.current.page);
    await advance(1);
  };
  const again = (): void => {
    tab.current = load();
  };
  return {
    ask: (step, ...args) => answerIn(tab.current, advance, [step, args]),
    reload: act((page) => {
      page.leave({ toReturn: false });
      again();
    }),
    leave: act((page) => void page.leave({ toReturn: true })),
    comeBack: act((page) => {
      if (page.comeBack() === 'gone') again();
    }),
    close: act((page) => void page.leave({ toReturn: false })),
    crash: act((page) => page.thread.end()),
    hide: act((page) => page.setHidden(true)),
    show: act((page) => page.setHidden(false)),
    freeze: act((page) => page.freeze('timers')),
    thaw: act((page) => page.thaw(true)),
  };
}

export async function withSimulatedBrowser(
  how: {
    readonly engine: EngineName;
    readonly scripts: ContractScripts;
    readonly tampering?: Partial<Tampering>;
    readonly otherwise?: Partial<BrowserKind>;
  },
  play: (browser: ContractBrowser) => Promise<JsonValue>
): Promise<JsonValue> {
  const { scripts, engine, tampering = {}, otherwise = {} } = how;
  const session = await virtualTimeRuntime().open(1);
  const browser = openBrowser(session, {
    kind: { ...KINDS[engine], ...otherwise },
    programs: {
      worker: (url) =>
        url === '/contract-worker.js'
          ? (globals) => scripts.worker(globals).scope
          : undefined,
      sharedWorker: (url) =>
        url === '/contract-shared-worker.js'
          ? (globals) => scripts.sharedWorker(globals).scope
          : undefined,
    },
    tampering: () => tampering,
  });
  const running: Running = {
    advance: oneAtATime(session),
    browser,
    sharedWorkers: createSharedWorkers(browser),
    scripts,
    pages: new Set(),
    tally: { opened: 0 },
  };
  const { deviceArea } = browser;
  try {
    return await play({
      open: async (tab = { hasStorage: true }) => tabIn(running, tab),
      pause: running.advance,
      restart: async (ending) => {
        for (const page of [...running.pages])
          if (ending === 'closed') page.leave({ toReturn: false });
          else page.thread.end();
        if (ending === 'closed') deviceArea.saveNow();
        else deviceArea.loseUnsaved();
      },
    });
  } finally {
    await session.dispose();
  }
}
