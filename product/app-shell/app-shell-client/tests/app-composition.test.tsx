import { describe, expect, it, mock } from 'bun:test';
import { createClient } from '@product/app-root-client/create-client';
import {
  APP_SUB_CLIENTS,
  onAppGamePluginsLoaded,
} from '@product/app-shell-client/app-sub-clients';
import { APP } from '@product/app-shell-shared/app-subs';
import { Handles } from '@product/test-ids-shared/handles';
import { memoryHistory } from '@solidjs/router';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@solidjs/testing-library';

import type { HarnessClientEnv } from './harness-client-env';
import { harnessClientEnv } from './harness-client-env';
import { hostedSpaceFixture } from './hosted-space-fixture';

const BOOT_TIMEOUT_MS = 15_000;
const TAB_HANDLES = [
  Handles.tabSpaces,
  Handles.tabSearch,
  Handles.tabNotifications,
  Handles.tabProfile,
];

type ComposedApp = {
  readonly harness: HarnessClientEnv;
  readonly history: ReturnType<typeof memoryHistory>;
};

function screenNode(screenId: string): Element | null {
  return document.querySelector(`[data-screen="${screenId}"]`);
}

function bootChromeNode(): Element | null {
  return document.querySelector(
    `[data-testid="${Handles.bootLoading}"], [data-component="LocalDatabaseBootErrorScreen"]`
  );
}

async function waitForScreen(screenId: string): Promise<Element> {
  return waitFor(
    () => {
      const node = screenNode(screenId);
      if (node === null) throw new Error(`screen ${screenId} not rendered`);
      return node;
    },
    { timeout: BOOT_TIMEOUT_MS }
  );
}

function stubHostSize(size: { width: number; height: number }): () => void {
  const proto = HTMLElement.prototype;
  const original = proto.getBoundingClientRect;
  proto.getBoundingClientRect = function getBoundingClientRect(): DOMRect {
    return new DOMRect(0, 0, size.width, size.height);
  };
  return () => {
    proto.getBoundingClientRect = original;
  };
}

async function withComposedApp(
  options: {
    readonly seed: number;
    readonly hosting?: boolean;
    readonly hostSize?: { readonly width: number; readonly height: number };
  },
  body: (app: ComposedApp) => Promise<void>
): Promise<void> {
  const restoreHostSize = options.hostSize
    ? stubHostSize(options.hostSize)
    : null;
  const harness = await harnessClientEnv({ seed: options.seed });
  const client = createClient(harness.env, {
    subs: options.hosting
      ? [hostedSpaceFixture(false), ...APP_SUB_CLIENTS]
      : APP_SUB_CLIENTS,
    loadApp: () => Promise.resolve(APP),
  });
  const history = memoryHistory();
  const view = render(() => <client.App embedded history={history} />);
  try {
    await body({ harness, history });
  } finally {
    view.unmount();
    await client.close();
    restoreHostSize?.();
    await harness.dispose();
  }
}

async function advanceToSpaces({ harness }: ComposedApp): Promise<void> {
  await harness.session.advanceTime(1_000);
  await harness.session.waitForIdle();
  await waitForScreen('spaces');
}

async function bootsThroughPaintGate(app: ComposedApp): Promise<void> {
  const { harness, history } = app;
  expect(bootChromeNode()).not.toBeNull();
  expect(screenNode('spaces')).toBeNull();

  await advanceToSpaces(app);
  expect(bootChromeNode()).toBeNull();

  for (const handle of TAB_HANDLES) {
    expect(screen.getByTestId(handle)).toBeInTheDocument();
  }
  expect(screen.getByTestId(Handles.tabSpaces)).toHaveAttribute(
    'aria-current',
    'page'
  );
  expect(screen.getByTestId(Handles.statusCurrentUser)).toBeInTheDocument();

  history.set({ value: '/more' });
  await waitForScreen('more');
  const tabsPane = document.querySelector('[data-tab-pane="__tabs__"]');
  expect(tabsPane).not.toBeNull();
  expect(tabsPane).toHaveAttribute('data-tab-active', 'false');
  expect(tabsPane).toHaveAttribute('hidden');
  expect(tabsPane).toHaveAttribute('inert');
  expect(tabsPane).toHaveAttribute('aria-hidden', 'true');
  expect(tabsPane?.contains(screenNode('spaces'))).toBe(true);
  expect(tabsPane?.contains(screen.getByTestId(Handles.tabSpaces))).toBe(true);

  history.set({ value: '/admin' });
  await waitForScreen('admin-denied');
  history.set({ value: '/admin/observatory' });
  await waitForScreen('observatory-permission');

  expect(harness.requests).toEqual([]);
}

async function paintsWideHeaderIsland(app: ComposedApp): Promise<void> {
  await advanceToSpaces(app);

  expect(screen.queryByText('App crashed!')).toBeNull();
  expect(document.querySelector('[data-component="AppBar"]')).not.toBeNull();
  expect(document.querySelector('[data-component="AppFrame"]')).toHaveAttribute(
    'data-mode',
    'wide'
  );
  for (const handle of TAB_HANDLES) {
    expect(screen.getByTestId(handle)).toBeInTheDocument();
  }
}

async function opensAccountMenu(app: ComposedApp): Promise<void> {
  await advanceToSpaces(app);

  fireEvent.click(screen.getByTestId(Handles.statusCurrentUser));
  expect(screen.queryByText('App crashed!')).toBeNull();
  await waitFor(() =>
    expect(screen.getByTestId(Handles.globalMenuSettings)).toBeInTheDocument()
  );
}

async function browseFromHome(
  app: ComposedApp,
  hosting: boolean
): Promise<void> {
  const downloaded = mock();
  const stopListening = onAppGamePluginsLoaded(downloaded);
  try {
    await advanceToSpaces(app);
    const ready = await screen.findByTestId(Handles.spacesListReady);
    const lobby = within(ready);
    expect(screen.getByTestId(Handles.spaceStart)).toBeVisible();
    const active = hosting ? Handles.spacesHostingCount : Handles.playNow;
    expect(lobby.getByTestId(active)).toBeVisible();
    expect(
      lobby.getAllByRole('tab').map((item) => item.dataset['testid'])
    ).toEqual([
      Handles.spacesActiveTab,
      Handles.spacesGamesTab,
      Handles.spacesDiscoverTab,
    ]);
    expect(lobby.queryByTestId('browse-games')).toBeNull();
    const tab = lobby.getByRole('tab', { name: 'Games' });
    tab.focus();
    fireEvent.click(tab);
    const games = await lobby.findByTestId('browse-games');
    expect(document.activeElement).toBe(tab);
    expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(lobby.queryByTestId(active)).toBeNull();
    expect(lobby.getAllByTestId(/^browse-game-/)).toHaveLength(10);
    const scroll = games.closest('[data-component="ScreenBodyScrollView"]');
    expect(
      ready.querySelectorAll('[data-component="ScreenBodyScrollView"]')
    ).toHaveLength(1);
    expect(scroll?.contains(lobby.getByTestId('browse-game-numberlink'))).toBe(
      true
    );
    expect(screen.queryByTestId(Handles.spaceStart)).toBeNull();
    fireEvent.click(lobby.getByText('Puzzles'));
    expect(lobby.getAllByTestId(/^browse-game-/)).toHaveLength(4);
    expect(lobby.getByTestId('browse-game-word-tiles')).toHaveTextContent(
      'Puzzle'
    );
    fireEvent.click(lobby.getByTestId(Handles.spacesActiveTab));
    expect(lobby.getByTestId(active)).toBeVisible();
    expect(lobby.queryByTestId('browse-games')).toBeNull();
    expect(screen.getByTestId(Handles.spaceStart)).toBeVisible();
    expect(app.history.get()).toBe('/');
    expect(downloaded).not.toHaveBeenCalled();
  } finally {
    stopListening();
  }
}

describe('app composition', () => {
  it.each([
    [320, 568, false],
    [1440, 900, true],
  ] as const)(
    'browses all games on home at %i × %i without loading a game (hosting: %s)',
    (width, height, hosting) =>
      withComposedApp(
        { seed: 38, hostSize: { width, height }, hosting },
        (app) => browseFromHome(app, hosting)
      ),
    30_000
  );

  it(
    'boots through the paint gate into the tabbed Spaces screen and routes',
    () => withComposedApp({ seed: 7 }, bootsThroughPaintGate),
    30_000
  );

  it(
    'paints the wide header island without crashing on notifications chrome',
    () =>
      withComposedApp(
        { seed: 11, hostSize: { width: 1280, height: 900 } },
        paintsWideHeaderIsland
      ),
    30_000
  );

  it(
    'opens the account menu without a surface-stack crash',
    () => withComposedApp({ seed: 13 }, opensAccountMenu),
    30_000
  );
});
