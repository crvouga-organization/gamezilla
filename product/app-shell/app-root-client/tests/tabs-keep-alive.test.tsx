import { afterEach, expect, test } from 'bun:test';
import { i18n } from '@lingui/core';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AppPreferences } from '@platform/design-system-client/application-host';
import { createMotionPreference } from '@platform/device-shared/motion-preference';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import {
  Observation,
  SampleAction,
} from '@platform/ui-evidence-client/testing';
import { Journey } from '@platform/ui-semantic-client/semantic-page';
import { TaskSession } from '@platform/ui-semantic-client/testing';
import { defineSubClient } from '@product/app-module-client/client';
import { composeSubClients } from '@product/app-module-client/compose-client';
import { AppCompositionProvider } from '@product/app-root-client/app-subs-context';
import { buildAppRoutes } from '@product/app-root-client/routes';
import { PersistentTabDeck } from '@product/app-root-client/tabs-layout';
import {
  BrowserOpening,
  OpeningContent,
} from '@product/ui-shell-client/opening';
import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup, render, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function createTestTabs(preloadSearch?: () => Promise<unknown>) {
  let homeMounts = 0;
  let searchMounts = 0;

  function HomeTab(): JSX.Element {
    homeMounts += 1;
    const [count, setCount] = createSignal(0);
    return (
      <SampleAction testId="home-counter" run={() => setCount((n) => n + 1)}>
        Home:{count()}
      </SampleAction>
    );
  }

  function SearchTab(): JSX.Element {
    searchMounts += 1;
    return <Observation testId="search-tab">Search</Observation>;
  }

  const sub = defineSubClient({
    name: 'test-tabs',
    tabsDockPlace: () => <Observation testId="tab-dock">Dock</Observation>,
    routes: [
      { path: '/', tab: true, component: HomeTab },
      {
        path: '/search',
        tab: true,
        component: Object.assign(SearchTab, { preload: preloadSearch }),
      },
      {
        path: '/stack',
        component: () => <Observation testId="stack">Stack</Observation>,
      },
    ],
  });
  return {
    clients: composeSubClients([sub]),
    mounts: () => ({ home: homeMounts, search: searchMounts }),
  };
}

function createTabRouter(
  clients: ReturnType<typeof createTestTabs>['clients']
) {
  const history = memoryHistory();
  const Router = createRouter({
    routes: buildAppRoutes(clients.routes),
    history: {
      get: history.get,
      set: history.set,
      init: history.listen,
      utils: { go: history.go },
    },
  });

  return { history, Router };
}

function SettingsStub(): JSX.Element {
  return <Observation testId="settings">Settings</Observation>;
}

function renderDeck(
  options:
    | { readonly persistent?: boolean; readonly prewarmReady?: () => boolean }
    | undefined,
  children: () => JSX.Element
): JSX.Element {
  if (!options?.persistent) return children();
  return (
    <PersistentTabDeck
      prewarmReady={options.prewarmReady ?? (() => false)}
      settings={SettingsStub}
    >
      {children()}
    </PersistentTabDeck>
  );
}

function mountKeepAliveTabs(options?: {
  readonly persistent?: boolean;
  readonly compact?: boolean;
  readonly wrap?: (renderDeck: () => JSX.Element) => JSX.Element;
  readonly prewarmReady?: () => boolean;
  readonly preloadSearch?: () => Promise<unknown>;
  readonly frame?: FramePort;
}) {
  const { clients, mounts } = createTestTabs(options?.preloadSearch);
  const harness = createHarnessClock();
  const { history, Router } = createTabRouter(clients);

  const content = () => (
    <I18nProvider i18n={i18n}>
      <ClockProvider
        clock={harness.clock}
        timers={harness.timers}
        frame={options?.frame}
      >
        <TaskSession
          scope="content"
          collection={
            options?.compact
              ? { width: 390, height: 757 }
              : { width: 1280, height: 800 }
          }
        >
          <AppPreferences
            kv={new KvImplInMemory()}
            motion={createMotionPreference()}
          >
            <AppCompositionProvider
              value={{
                clients,
                loadApp: () => Promise.reject(new Error('unused')),
              }}
            >
              <Router>
                {(route) => (
                  <Journey history="local">
                    {renderDeck(options, () => route.children)}
                  </Journey>
                )}
              </Router>
            </AppCompositionProvider>
          </AppPreferences>
        </TaskSession>
      </ClockProvider>
    </I18nProvider>
  );
  render(() => (options?.wrap ? options.wrap(content) : content()));

  return {
    open: (path: string) => history.set({ value: path }),
    mounts,
    advance: (ms: number) => harness.clock.advance(ms),
  };
}

function paneActive(path: string): string | null {
  return (
    document
      .querySelector(`[data-tab-pane="${path}"]`)
      ?.getAttribute('data-tab-active') ?? null
  );
}

test('switching top-level tabs keeps visited tabs mounted and preserves local state', async () => {
  const app = mountKeepAliveTabs();
  await waitFor(() =>
    expect(document.querySelector('[data-testid="home-counter"]')).toBeTruthy()
  );
  expect(app.mounts()).toEqual({ home: 1, search: 0 });

  const button = document.querySelector<HTMLButtonElement>(
    '[data-testid="home-counter"]'
  );
  button?.click();
  expect(button?.textContent).toBe('Home:1');

  app.open('/search');
  await waitFor(() => expect(paneActive('/search')).toBe('true'));
  expect(app.mounts()).toEqual({ home: 1, search: 1 });
  expect(paneActive('/')).toBe('false');

  app.open('/');
  await waitFor(() => expect(paneActive('/')).toBe('true'));
  expect(app.mounts()).toEqual({ home: 1, search: 1 });
  expect(
    document.querySelector('[data-testid="home-counter"]')?.textContent
  ).toBe('Home:1');
});

test('PersistentTabDeck idle-prewarms tabs and keeps them alive across stack routes', async () => {
  const [ready, setReady] = createSignal(false);
  const app = mountKeepAliveTabs({ persistent: true, prewarmReady: ready });
  await waitFor(() =>
    expect(document.querySelector('[data-testid="home-counter"]')).toBeTruthy()
  );
  expect(app.mounts()).toEqual({ home: 1, search: 0 });

  setReady(true);
  flush();
  app.advance(200);
  flush();
  await waitFor(() => expect(app.mounts()).toEqual({ home: 1, search: 1 }));
  expect(paneActive('/search')).toBe('false');

  document
    .querySelector<HTMLButtonElement>('[data-testid="home-counter"]')
    ?.click();
  app.open('/stack');
  await waitFor(() =>
    expect(document.querySelector('[data-testid="stack"]')).toBeTruthy()
  );
  expect(paneActive('__tabs__')).toBe('false');

  app.open('/');
  await waitFor(() => expect(paneActive('__tabs__')).toBe('true'));
  expect(app.mounts()).toEqual({ home: 1, search: 1 });
  expect(
    document.querySelector('[data-testid="home-counter"]')?.textContent
  ).toBe('Home:1');
});

test('leaving the tabs cancels an in-flight background mount and returning resumes it', async () => {
  const loading = Promise.withResolvers<void>();
  let attempts = 0;
  const app = mountKeepAliveTabs({
    persistent: true,
    prewarmReady: () => true,
    preloadSearch: () => {
      attempts++;
      return loading.promise;
    },
  });
  await waitFor(() => expect(paneActive('/')).toBe('true'));
  app.advance(200);
  flush();
  expect(attempts).toBe(1);
  expect(app.mounts()).toEqual({ home: 1, search: 0 });
  app.open('/stack');
  await waitFor(() => expect(paneActive('__tabs__')).toBe('false'));
  loading.resolve();
  await loading.promise;
  app.advance(1000);
  flush();
  expect(app.mounts()).toEqual({ home: 1, search: 0 });
  expect(attempts).toBe(1);
  app.open('/');
  await waitFor(() => expect(paneActive('__tabs__')).toBe('true'));
  app.advance(200);
  await waitFor(() => expect(app.mounts()).toEqual({ home: 1, search: 1 }));
});

test('selecting a tab can mount it immediately while background loading is pending', async () => {
  const loading = Promise.withResolvers<void>();
  const app = mountKeepAliveTabs({
    persistent: true,
    prewarmReady: () => true,
    preloadSearch: () => loading.promise,
  });
  await waitFor(() => expect(paneActive('/')).toBe('true'));
  app.advance(200);
  flush();
  expect(app.mounts().search).toBe(0);
  app.open('/search');
  await waitFor(() => expect(paneActive('/search')).toBe('true'));
  loading.resolve();
  await loading.promise;
  flush();
  expect(app.mounts()).toEqual({ home: 1, search: 1 });
});

test('PersistentTabDeck does not eagerly mount /more before the user visits Settings', async () => {
  const app = mountKeepAliveTabs({
    persistent: true,
    prewarmReady: () => true,
  });
  await waitFor(() => expect(paneActive('/')).toBe('true'));
  app.advance(1000);
  flush();
  expect(paneActive('/more')).toBeNull();
});

test('entering Settings from a sibling screen paints it before the hidden Settings pane mounts', async () => {
  const frames: (() => void)[] = [];
  const app = mountKeepAliveTabs({
    persistent: true,
    frame: {
      synchronizedWithPaint: true,
      request: (paint) => frames.push(() => paint(0)),
      cancel: () => undefined,
    },
  });
  await waitFor(() => expect(paneActive('/')).toBe('true'));
  app.open('/more/account');
  flush();
  expect(paneActive('/more')).toBeNull();
  for (const paint of frames.splice(0)) paint();
  app.advance(0);
  flush();
  await waitFor(() => expect(paneActive('/more')).toBe('false'));
  app.open('/more');
  await waitFor(() => expect(paneActive('/more')).toBe('true'));
});

test('landing on Settings mounts its pane without waiting for a paint', async () => {
  const app = mountKeepAliveTabs({
    persistent: true,
    frame: {
      synchronizedWithPaint: true,
      request: () => 0,
      cancel: () => undefined,
    },
  });
  await waitFor(() => expect(paneActive('/')).toBe('true'));
  app.open('/more');
  await waitFor(() => expect(paneActive('/more')).toBe('true'));
});

test.each([true, false])(
  'cold opening reserves navigation before dock activities mount (compact=%s)',
  async (compact) => {
    const shell = document.createElement('div');
    shell.dataset['startupShell'] = '';
    const root = document.createElement('div');
    document.body.append(shell, root);
    const time = createHarnessClock();
    const frames: (() => void)[] = [];
    const [active, activate] = createSignal(false);
    const settle = async () => {
      for (let turn = 0; turn < 4; turn++) {
        flush();
        time.clock.advance(0);
        await Promise.resolve();
      }
    };
    try {
      const app = mountKeepAliveTabs({
        persistent: true,
        compact,
        wrap: (deck) => (
          <BrowserOpening
            root={root}
            timers={time.timers}
            frames={{ request: (paint) => frames.push(() => paint(0)) }}
          >
            <OpeningContent>{active() ? deck() : null}</OpeningContent>
          </BrowserOpening>
        ),
      });
      await settle();
      expect(shell.isConnected).toBe(false);
      activate(true);
      await settle();
      expect(app.mounts().home).toBe(1);
      const dock = () => document.querySelector('[data-testid="tab-dock"]');
      const navigation = () =>
        document.querySelector('[data-component="AppTabBar"]');
      const first = navigation();
      if (compact) expect(first).not.toBeNull();
      expect(dock()).toBeNull();
      for (const paint of frames.splice(0)) paint();
      await settle();
      expect(dock()).toBeTruthy();
      expect(navigation()).toBe(first);
      expect(app.mounts().home).toBe(1);
    } finally {
      root.remove();
      shell.remove();
    }
  }
);

function paintedFrame() {
  const waiting = new Map<number, (at: number) => void>();
  let requested = 0;
  const port: FramePort = {
    synchronizedWithPaint: true,
    request: (callback) => {
      requested += 1;
      waiting.set(requested, callback);
      return requested;
    },
    cancel: (handle) => {
      waiting.delete(handle);
    },
  };
  return {
    port,
    paint: (): void => {
      const due = [...waiting.values()];
      waiting.clear();
      for (const callback of due) callback(0);
    },
  };
}

test('a prewarmed tab mounts one paint after its code arrives, not in the load turn', async () => {
  const loading = Promise.withResolvers<void>();
  const frames = paintedFrame();
  const app = mountKeepAliveTabs({
    persistent: true,
    prewarmReady: () => true,
    preloadSearch: () => loading.promise,
    frame: frames.port,
  });
  await waitFor(() => expect(paneActive('/')).toBe('true'));
  app.advance(200);
  flush();
  loading.resolve();
  await loading.promise;
  flush();
  expect(app.mounts().search).toBe(0);
  frames.paint();
  app.advance(0);
  await waitFor(() => expect(app.mounts().search).toBe(1));
});

test('a prewarmed tab that loads after the tabs were left never mounts', async () => {
  const loading = Promise.withResolvers<void>();
  const frames = paintedFrame();
  const app = mountKeepAliveTabs({
    persistent: true,
    prewarmReady: () => true,
    preloadSearch: () => loading.promise,
    frame: frames.port,
  });
  await waitFor(() => expect(paneActive('/')).toBe('true'));
  app.advance(200);
  flush();
  loading.resolve();
  await loading.promise;
  flush();
  app.open('/stack');
  await waitFor(() => expect(paneActive('__tabs__')).toBe('false'));
  frames.paint();
  app.advance(1000);
  flush();
  expect(app.mounts().search).toBe(0);
});

// regression: address-in-capitals-blank
test.each(['/Search', '/SEARCH/'])(
  'the address %s shows the screen it opens',
  async (address) => {
    const app = mountKeepAliveTabs({ persistent: true });
    await waitFor(() => expect(paneActive('/')).toBe('true'));
    app.open(address);
    await waitFor(() => expect(paneActive('/search')).toBe('true'));
    expect(paneActive('/')).toBe('false');
  }
);
