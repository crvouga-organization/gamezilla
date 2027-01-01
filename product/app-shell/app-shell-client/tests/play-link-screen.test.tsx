import { expect, mock, test } from 'bun:test';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { defineSubClient } from '@product/app-module-client/client';
import { createClient } from '@product/app-root-client/create-client';
import { PlayLinkScreen } from '@product/app-shell-client/play-link-screen';
import { APP } from '@product/app-shell-shared/app-subs';
import {
  PLAY_GAME_ROUTE,
  PLAY_PATH,
} from '@product/quick-play-client/quick-play-kind';
import { encodeSpaceActionKey } from '@product/spaces-client/space-home-actions';
import { SpaceOpenRoomsStoreProvider } from '@product/spaces-client/space-open-rooms-store';
import { memoryHistory } from '@solidjs/router';
import { render, screen, waitFor } from '@solidjs/testing-library';
import { harnessClientEnv } from './harness-client-env';

async function playLinks() {
  const harness = await harnessClientEnv();
  const { kv } = harness.env;
  const get = kv.get.bind(kv);
  const stored = Promise.withResolvers<Awaited<ReturnType<typeof get>>>();
  kv.get = (key) =>
    key === 'space.actions/recent' ? stored.promise : get(key);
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
  const links = defineSubClient({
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
  const client = createClient(harness.env, {
    subs: [links],
    loadApp: () => Promise.resolve(APP),
  });
  const history = memoryHistory();
  const redirect = mock(history.set);
  const view = render(() => (
    <client.App embedded history={{ ...history, set: redirect }} />
  ));
  const settle = async (ms = 0) => {
    await harness.session.advanceTime(ms);
    await harness.session.waitForIdle();
  };
  const visit = async (value: string) => {
    history.set({ value });
    await settle();
  };
  const starting = () => waitFor(() => expect(starts).toEqual(['startSpace']));
  return {
    stored,
    created,
    starts,
    redirect,
    settle,
    visit,
    starting,
    async follow(path: string) {
      await settle(1_000);
      await visit(path);
      await waitFor(() =>
        expect(
          document.querySelector('[data-screen="play-link"]')
        ).not.toBeNull()
      );
    },
    async expectBoard(address: RegExp) {
      await starting();
      created.resolve(undefined);
      await waitFor(() => expect(history.get()).toMatch(address));
      await settle();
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

const CONNECT_FOUR = {
  'ui.prefs/value': [encodeSpaceActionKey('connect-four', 'vs-bot')],
};
const FOUR_BOARD = /^\/space\/[^?]+\?game=connect-four&play=computer$/;
const CHESS_BOARD = /^\/space\/[^?]+\?game=chess&play=computer$/;

test('Play now reopens the last game even when history loads after the link', async () => {
  await using link = await playLinks();
  await link.follow('/play');
  await link.settle(2_000);
  expect(screen.queryByText('Opening Chess…')).toBeNull();
  expect(screen.queryByTestId('play-link-unavailable')).toBeNull();
  expect(link.starts).toEqual([]);
  link.stored.resolve(CONNECT_FOUR);
  await link.expectBoard(FOUR_BOARD);
});

test('a named link starts immediately and keeps its game when history arrives', async () => {
  await using link = await playLinks();
  await link.follow('/play/numberlink');
  await link.starting();
  link.stored.resolve(CONNECT_FOUR);
  await link.settle();
  await link.expectBoard(/^\/space\/[^?]+\?game=numberlink&play=puzzle$/);
});

test('changing the named game while opening uses the same space and the latest link', async () => {
  await using link = await playLinks();
  await link.follow('/play/chess');
  await link.starting();
  await link.visit('/play/connect-four');
  await link.expectBoard(FOUR_BOARD);
});

test('a missing game offers the way home without waiting for history', async () => {
  await using link = await playLinks();
  await link.follow('/play/ludo');
  expect(screen.getByTestId('play-link-unavailable')).toBeVisible();
  expect(link.starts).toEqual([]);
  expect(link.redirect).not.toHaveBeenCalled();
});

test.each(['empty', 'unavailable'])(
  'Play now starts Chess once when history is %s',
  async (read) => {
    await using link = await playLinks();
    await link.follow('/play');
    if (read === 'empty') link.stored.resolve(null);
    else link.stored.reject(new Error('Storage unavailable'));
    await link.expectBoard(CHESS_BOARD);
  }
);

test('a stalled read cannot keep Play now waiting forever or redirect again', async () => {
  await using link = await playLinks();
  await link.follow('/play');
  await link.settle(5_000);
  await link.expectBoard(CHESS_BOARD);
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
  await link.expectBoard(FOUR_BOARD);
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
