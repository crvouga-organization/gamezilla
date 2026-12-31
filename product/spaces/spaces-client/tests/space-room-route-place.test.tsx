import { afterEach, expect, test } from 'bun:test';
import type { Sql } from '@platform/sql-shared/sql';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { NavigationSession } from '@platform/ui-semantic-client/testing';
import { SpaceOpenRoomsProvider } from '@product/spaces-client/space-open-rooms-context';
import { isSpaceDetailHref } from '@product/spaces-client/space-routes';
import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup, render, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { OpenRoomsProviders, SPACE_ID, USER_ID } from './open-rooms-providers';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

afterEach(cleanup);

const OTHER_USER_ID = '44444444-4444-4444-8444-444444444444';
const OTHER_SPACE_ID = '55555555-5555-4555-8555-555555555555';

function spaceEngine(hostId: string) {
  const spaceRow = {
    id: SPACE_ID,
    title: 'Open space',
    host_id: hostId,
    host_member_id: hostId,
    host_account_id: hostId,
    stopped_at: null,
    ended_at: null,
    deleted_at: null,
    visibility: 'private',
    is_open: 1,
    is_member: 1,
  };
  return syncEngineDouble({
    watch: watchRows((query: Sql<unknown>) => {
      let rows: readonly Record<string, unknown>[] = [];
      if (query.sql.includes('FROM spaces_open_sessions')) {
        rows = [{ space_id: SPACE_ID }];
      } else if (/\bFROM\s+spaces\b/.test(query.sql)) {
        rows = [spaceRow];
      }
      return {
        rows: () => rows,
        hydrated: () => true,
        subscribe: () => () => undefined,
      };
    }),
    mutationFeedback: () => answeredEmpty(),
    subscribeQuery: settledQuerySubscription,
    status: {
      getSnapshot: () => ({
        ...INITIAL_SYNC_STATUS,
        hasEverSynced: true,
        online: true,
      }),
      subscribe: () => () => undefined,
    },
  });
}

function openOnRoute(initialHref: string, hostId: string) {
  const clientIds: string[] = [];
  let navigate: (href: string) => void = () => {
    throw new Error('router is not mounted');
  };
  const history = memoryHistory();
  history.set({ value: initialHref });
  const Router = createRouter({
    history,
    routes: [
      { path: '/', component: () => null },
      { path: '/space/:id', component: () => null },
    ],
  });
  function NavCapture(): JSX.Element {
    const router = useRouter();
    navigate = (href) => router.replace(href);
    return null;
  }
  const view = render(() => (
    <Router>
      {(route) => (
        <NavigationSession history="memory">
          <NavCapture />
          <OpenRoomsProviders
            engine={spaceEngine(hostId)}
            createId={() => 'session-1'}
            onTransport={(clientId) => clientIds.push(clientId)}
          >
            <SpaceOpenRoomsProvider>{route.children}</SpaceOpenRoomsProvider>
          </OpenRoomsProviders>
        </NavigationSession>
      )}
    </Router>
  ));
  return {
    clientIds,
    navigate: (href: string) => navigate(href),
    unmount: () => view.unmount(),
  };
}

test('isSpaceDetailHref matches only the target space detail path', () => {
  expect(isSpaceDetailHref(`/space/${SPACE_ID}`, SPACE_ID)).toBe(true);
  expect(isSpaceDetailHref(`/space/${SPACE_ID}/`, SPACE_ID)).toBe(true);
  expect(isSpaceDetailHref(`/space/${SPACE_ID}?game=chess`, SPACE_ID)).toBe(
    true
  );
  expect(isSpaceDetailHref(`/space/${SPACE_ID}#board`, SPACE_ID)).toBe(true);
  expect(isSpaceDetailHref('/', SPACE_ID)).toBe(false);
  expect(isSpaceDetailHref(`/space/${SPACE_ID}2`, SPACE_ID)).toBe(false);
  expect(isSpaceDetailHref(`/space/${SPACE_ID}/extra`, SPACE_ID)).toBe(false);
  expect(isSpaceDetailHref(`/space/${SPACE_ID}`, '')).toBe(false);
});

test('a guest opening directly on /space/:id connects once as viewing and switches to lobby on exit', async () => {
  const opened = openOnRoute(`/space/${SPACE_ID}?game=chess`, OTHER_USER_ID);
  try {
    await waitFor(() => expect(opened.clientIds).toHaveLength(1));
    expect(opened.clientIds[0]).toBe('session-1');

    opened.navigate('/');
    await waitFor(() => expect(opened.clientIds).toHaveLength(2));
    expect(opened.clientIds[1]).toBe('lobby:session-1');
  } finally {
    opened.unmount();
  }
});

test('a host opening directly on /space/:id connects once as viewing and switches to away on exit', async () => {
  const opened = openOnRoute(`/space/${SPACE_ID}`, USER_ID);
  try {
    await waitFor(() => expect(opened.clientIds).toHaveLength(1));
    expect(opened.clientIds[0]).toBe('session-1');

    opened.navigate('/');
    await waitFor(() => expect(opened.clientIds).toHaveLength(2));
    expect(opened.clientIds[1]).toBe('away:session-1');
  } finally {
    opened.unmount();
  }
});

test('opening a different space route keeps the background open space in lobby mode', async () => {
  const opened = openOnRoute(`/space/${OTHER_SPACE_ID}`, OTHER_USER_ID);
  try {
    await waitFor(() => expect(opened.clientIds).toHaveLength(1));
    expect(opened.clientIds[0]).toBe('lobby:session-1');
  } finally {
    opened.unmount();
  }
});
