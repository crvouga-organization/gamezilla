import { afterEach, expect, test } from 'bun:test';
import type { Sql } from '@platform/sql-shared/sql';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { SpaceOpenRoomsProvider } from '@product/spaces-client/space-open-rooms-context';
import { useSpaceOpenRooms } from '@product/spaces-client/space-open-rooms-store';
import { cleanup, render, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import {
  DEVICE_ID,
  OpenRoomsProviders,
  SPACE_ID,
} from './open-rooms-providers';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

afterEach(cleanup);

const HOST_ID = '44444444-4444-4444-8444-444444444444';

const OPEN_SPACE = {
  id: SPACE_ID,
  title: 'Open space',
  host_id: HOST_ID,
  host_member_id: HOST_ID,
  host_account_id: HOST_ID,
  stopped_at: null,
  ended_at: null,
  deleted_at: null,
  visibility: 'public',
};

function guestRowsFor(query: Sql<unknown>, isJoined: boolean) {
  const mine = [{ space_id: SPACE_ID, device_id: DEVICE_ID }];
  if (query.sql.includes('WHERE false')) return [];
  if (query.sql.includes('is_member')) {
    const joined = isJoined ? 1 : 0;
    return [{ ...OPEN_SPACE, is_open: joined, is_member: joined }];
  }
  if (query.sql.includes('FROM spaces_open_sessions'))
    return isJoined ? mine : [];
  return /\bFROM\s+spaces\b/.test(query.sql) ? [OPEN_SPACE] : [];
}

function guestRows() {
  const listeners = new Set<() => void>();
  let isJoined = false;
  const watch = watchRows((query: Sql<unknown>) => {
    const joinedRows = guestRowsFor(query, true);
    const leftRows = guestRowsFor(query, false);
    return {
      rows: () => (isJoined ? joinedRows : leftRows),
      hydrated: () => true,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
  });
  return {
    set: (joined: boolean) => {
      isJoined = joined;
      for (const heard of [...listeners]) heard();
    },
    engine: syncEngineDouble({
      watch,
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
    }),
  };
}

function openTab() {
  const rows = guestRows();
  const clientIds: string[] = [];
  let created = 0;
  let view: () => () => void = () => {
    throw new Error('the tab is not mounted');
  };
  function Tab(): JSX.Element {
    const rooms = useSpaceOpenRooms();
    view = () => rooms.view(SPACE_ID);
    return null;
  }
  const mounted = render(() => (
    <OpenRoomsProviders
      engine={rows.engine}
      createId={() => `id-${String(++created)}`}
      onTransport={(clientId) => clientIds.push(clientId)}
    >
      <SpaceOpenRoomsProvider>
        <Tab />
      </SpaceOpenRoomsProvider>
    </OpenRoomsProviders>
  ));
  const connects = async (change: () => void) => {
    const before = clientIds.length;
    change();
    await waitFor(() => expect(clientIds.length).toBeGreaterThan(before));
    return clientIds.at(-1);
  };
  return {
    show: () => view(),
    connects,
    join: () => rows.set(true),
    leave: () => rows.set(false),
    unmount: () => mounted.unmount(),
  };
}

test('a tab that stays on a space keeps one device id while its person leaves and joins again', async () => {
  const tab = openTab();
  const preview = await tab.connects(() => tab.show());
  expect(preview).toBeString();
  for (const change of [tab.join, tab.leave, tab.join, tab.leave, tab.join])
    expect(await tab.connects(change)).toBe(preview);
  tab.unmount();
});

test('a space that was left and closed gets a new device id next time', async () => {
  const tab = openTab();
  let close = (): void => undefined;
  const first = await tab.connects(() => {
    close = tab.show();
  });
  expect(await tab.connects(tab.join)).toBe(first);
  expect(await tab.connects(tab.leave)).toBe(first);
  close();
  await Promise.resolve();
  const second = await tab.connects(() => {
    tab.show();
  });
  expect(second).toBeString();
  expect(second).not.toBe(first);
  tab.unmount();
});

test('closing the page of a space the person is still in keeps its device id', async () => {
  const tab = openTab();
  let close = (): void => undefined;
  const first = await tab.connects(() => {
    close = tab.show();
  });
  expect(await tab.connects(tab.join)).toBe(first);
  expect(await tab.connects(close)).toBe(`lobby:${String(first)}`);
  expect(await tab.connects(() => tab.show())).toBe(first);
  tab.unmount();
});
