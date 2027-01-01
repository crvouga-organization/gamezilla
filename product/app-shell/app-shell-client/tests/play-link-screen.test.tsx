import { expect, mock, test } from 'bun:test';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { defineSubClient } from '@product/app-module-client/client';
import { createClient } from '@product/app-root-client/create-client';
import { GAME_OUTLINES } from '@product/app-shell-client/game-outlines';
import { PlayLinkScreen } from '@product/app-shell-client/play-link-screen';
import { APP } from '@product/app-shell-shared/app-subs';
import {
  PLAY_GAME_ROUTE,
  PLAY_PATH,
  type QuickPlayKind,
} from '@product/quick-play-client/quick-play-kind';
import { encodeSpaceActionKey } from '@product/spaces-client/space-home-actions';
import { SpaceOpenRoomsStoreProvider } from '@product/spaces-client/space-open-rooms-store';
import { memoryHistory } from '@solidjs/router';
import { fireEvent, render, screen, waitFor } from '@solidjs/testing-library';
import { type HarnessClientEnv, harnessClientEnv } from './harness-client-env';

function playLinkStorage(
  kv: HarnessClientEnv['env']['kv'],
  mode: 'online' | 'offline'
) {
  const get = kv.get.bind(kv);
  const stored = Promise.withResolvers<Awaited<ReturnType<typeof get>>>();
  kv.get = (key) => {
    if (key === 'space.actions/recent') return stored.promise;
    if (mode === 'offline' && key === 'app.prefs/work-offline')
      return Promise.resolve({ 'app.prefs/value': true });
    return get(key);
  };
  return stored;
}

function deferSpaceCreation() {
  const created = Promise.withResolvers<undefined>();
  const starts: string[] = [];
  const mutations: MutationClient = {
    query: () => Promise.resolve([]),
    drain: () => Promise.resolve(),
    mutate: async (mutation) => {
      starts.push(mutation.name);
      await created.promise;
      return { ok: true, mutationId: 'started' };
    },
  };
  const starting = () => waitFor(() => expect(starts).toEqual(['startSpace']));
  return { mutations, created, starts, starting };
}

function playLinkRoutes(mutations: MutationClient) {
  return defineSubClient({
    name: 'play-link-fixture',
    routes: [
      { path: '/', tab: true, component: () => null },
      { path: PLAY_PATH, component: PlayLinkScreen },
      { path: PLAY_GAME_ROUTE, component: PlayLinkScreen },
      { path: '/space/:id', component: () => null },
    ],
    session: (props) => (
      <MutationClientContext value={mutations}>
        <SpaceOpenRoomsStoreProvider>
          {props.children}
        </SpaceOpenRoomsStoreProvider>
      </MutationClientContext>
    ),
  });
}

function playLinkNavigation(session: HarnessClientEnv['session']) {
  const history = memoryHistory();
  const redirect = mock(history.set);
  const settle = async (ms = 0) => {
    await session.advanceTime(ms);
    await session.waitForIdle();
  };
  const visit = async (value: string) => {
    history.set({ value });
    await settle();
  };
  const follow = async (path: string) => {
    await settle(1_000);
    await visit(path);
    await waitFor(() =>
      expect(document.querySelector('[data-screen="play-link"]')).not.toBeNull()
    );
  };
  return { history, redirect, settle, visit, follow };
}

async function playLinks(mode: 'online' | 'offline' = 'online') {
  const harness = await harnessClientEnv();
  const stored = playLinkStorage(harness.env.kv, mode);
  const { mutations, created, starts, starting } = deferSpaceCreation();
  const client = createClient(harness.env, {
    subs: [playLinkRoutes(mutations)],
    loadApp: () => Promise.resolve(APP),
  });
  const { history, redirect, settle, visit, follow } = playLinkNavigation(
    harness.session
  );
  const view = render(() => (
    <client.App embedded history={{ ...history, set: redirect }} />
  ));
  return {
    stored,
    network: client.env.network,
    requests: harness.requests,
    created,
    starts,
    starting,
    redirect,
    settle,
    visit,
    follow,
    unmount: view.unmount,
    async expectBoard(game: string, kind: QuickPlayKind) {
      await starting();
      created.resolve(undefined);
      await waitFor(() => expect(redirect).toHaveBeenCalled());
      await settle();
      const [space, ...query] = history.get().split('?');
      expect(space).toMatch(/^\/space\/[^/]+$/);
      expect(query).toEqual([`game=${game}&play=${kind}`]);
      expect(starts).toEqual(['startSpace']);
      expect(redirect).toHaveBeenCalledTimes(1);
      expect(redirect).toHaveBeenCalledWith(
        expect.objectContaining({ replace: true, value: history.get() })
      );
    },
    async [Symbol.asyncDispose]() {
      view.unmount();
      stored.resolve(null);
      created.resolve(undefined);
      await client.close();
      await harness.dispose();
    },
  };
}

function recentActions(...actions: [game: string, screen: string][]) {
  return {
    'ui.prefs/value': actions.map(([game, screen]) =>
      encodeSpaceActionKey(game, screen)
    ),
  };
}

const CONNECT_FOUR = recentActions(['connect-four', 'vs-bot']);

test('Play now reopens the last game even when history loads after the link', async () => {
  await using link = await playLinks();
  await link.follow('/play');
  await link.settle(2_000);
  expect(screen.queryByText('Opening Chess…')).toBeNull();
  expect(screen.queryByTestId('play-link-unavailable')).toBeNull();
  expect(link.starts).toEqual([]);
  link.stored.resolve(CONNECT_FOUR);
  await link.expectBoard('connect-four', 'computer');
});

test('Play now ignores a stale gameId query and restores the last game', async () => {
  await using link = await playLinks();
  await link.follow('/play?gameId=chess');
  expect(screen.queryByText('Opening Chess…')).toBeNull();
  expect(link.starts).toEqual([]);
  link.stored.resolve(CONNECT_FOUR);
  await link.expectBoard('connect-four', 'computer');
});

test('Play now offline skips a connection-only game and restores the last local puzzle', async () => {
  await using link = await playLinks('offline');
  await link.follow('/play');
  expect((await link.network.getState()).isConnected).toBe(false);
  link.stored.resolve(
    recentActions(
      ['battleship', 'vs-bot'],
      ['sokoban', 'puzzle-library'],
      ['chess', 'vs-bot']
    )
  );
  await link.expectBoard('sokoban', 'puzzle');
  expect(link.requests).toEqual([]);
});

for (const game of GAME_OUTLINES) {
  const kind = game.bots ? 'computer' : 'puzzle';
  test(`/play/${game.id} opens in ${kind} mode without waiting for history`, async () => {
    await using link = await playLinks();
    await link.follow(`/play/${game.id}`);
    await link.expectBoard(game.id, kind);
  });
}

test('a named puzzle keeps its game and mode despite stale query values and late history', async () => {
  await using link = await playLinks();
  await link.follow('/play/numberlink?gameId=chess&play=computer');
  await link.starting();
  link.stored.resolve(CONNECT_FOUR);
  await link.settle();
  await link.expectBoard('numberlink', 'puzzle');
});

test('changing the named game while opening uses the same space and the latest link', async () => {
  await using link = await playLinks();
  await link.follow('/play/chess');
  await link.starting();
  await link.visit('/play/connect-four');
  await link.expectBoard('connect-four', 'computer');
});

test.each(['/play/ludo', '/play/chess%2Fextra?gameId=chess'])(
  '%s offers a way home without starting a game or waiting for history',
  async (path) => {
    await using link = await playLinks();
    await link.follow(path);
    expect(screen.getByTestId('play-link-unavailable')).toBeVisible();
    expect(link.starts).toEqual([]);
    expect(link.redirect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Go to home' }));
    await link.settle();
    expect(link.redirect).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ replace: true, value: '/' })
    );
  }
);

test('an invalid link cancels the redirect for the game it replaced', async () => {
  await using link = await playLinks();
  await link.follow('/play/chess');
  await link.starting();
  await link.visit('/play/ludo');
  link.created.resolve(undefined);
  await link.settle();
  expect(screen.getByTestId('play-link-unavailable')).toBeVisible();
  expect(link.starts).toEqual(['startSpace']);
  expect(link.redirect).not.toHaveBeenCalled();
});

test.each(['empty', 'unavailable'])(
  'Play now starts Chess once when history is %s',
  async (read) => {
    await using link = await playLinks();
    await link.follow('/play');
    if (read === 'empty') link.stored.resolve(null);
    else link.stored.reject(new Error('Storage unavailable'));
    await link.expectBoard('chess', 'computer');
  }
);

test('a stalled read cannot keep Play now waiting forever or redirect again', async () => {
  await using link = await playLinks();
  await link.follow('/play');
  await link.settle(5_000);
  await link.expectBoard('chess', 'computer');
  link.stored.resolve(CONNECT_FOUR);
  await link.settle();
  expect(link.redirect).toHaveBeenCalledTimes(1);
  expect(link.starts).toEqual(['startSpace']);
});

test('history arriving during a fallback start reuses that space and redirects once', async () => {
  await using link = await playLinks();
  await link.follow('/play');
  await link.settle(5_000);
  await link.starting();
  link.stored.resolve(CONNECT_FOUR);
  await link.settle();
  await link.expectBoard('connect-four', 'computer');
});

test('leaving before history is ready cancels Play now', async () => {
  await using link = await playLinks();
  await link.follow('/play');
  await link.visit('/');
  link.stored.resolve(CONNECT_FOUR);
  await link.settle(6_000);
  expect(link.starts).toEqual([]);
  expect(link.redirect).not.toHaveBeenCalled();
});

test('closing the app during space creation cancels the redirect', async () => {
  await using link = await playLinks();
  await link.follow('/play/chess');
  await link.starting();
  link.unmount();
  link.created.resolve(undefined);
  await link.settle();
  expect(link.redirect).not.toHaveBeenCalled();
});

test('a failed start returns home while the play link is still open', async () => {
  await using link = await playLinks();
  await link.follow('/play/connect-four');
  await link.starting();
  link.created.reject(new Error('Could not create space'));
  await link.settle();
  expect(link.redirect).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ replace: true, value: '/' })
  );
});

test.each(['succeeds', 'fails'])(
  'leaving during creation prevents a stale redirect when it %s',
  async (outcome) => {
    await using link = await playLinks();
    await link.follow('/play/connect-four');
    await link.starting();
    await link.visit('/');
    if (outcome === 'succeeds') link.created.resolve(undefined);
    else link.created.reject(new Error('Could not create space'));
    await link.settle();
    expect(link.redirect).not.toHaveBeenCalled();
  }
);
