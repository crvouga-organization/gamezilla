import { afterEach, beforeAll, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { preloadFloatingMenu } from '@platform/design-system-client/testing';
import { OFFLINE_STATUS, readable } from '@platform/room-client/room-client';
import type { RoomActor } from '@platform/room-shared/types';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { Sql } from '@platform/sql-shared/sql';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import type { SpaceCardQuickActions } from '@product/collab-ui-client/space-directory';
import { SpaceCardTestIds } from '@product/collab-ui-client/testing';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { GamesRegistryProvider } from '@product/spaces-client/games-registry-context';
import type { SpaceOpenRoomEntry } from '@product/spaces-client/space-open-rooms-store';
import {
  SpaceOpenRoomsStoreProvider,
  useSpaceOpenRoomsRegistry,
} from '@product/spaces-client/space-open-rooms-store';
import { SpacesList } from '@product/spaces-client/spaces-list';
import { useSpaceCardData } from '@product/spaces-client/use-space-card-data';
import type { GameClientDefinition } from '@product/spaces-shared/game';
import { GAME_HOME_SCREEN, GamesRoomAttr } from '@product/spaces-shared/games';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect, flush } from 'solid-js';
import { openSpaceRoom } from './open-space-room';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

beforeAll(preloadFloatingMenu);

afterEach(cleanup);

const NOW_MS = Date.parse('2026-12-09T06:00:00.000Z');
const TWELVE_MINUTES_AGO = '2026-12-09T05:48:00.000Z';
const HOST = '5a1e0000-0000-4000-8000-000000000001';
const GUEST = '5a1e0000-0000-4000-8000-000000000002';
const OUTSIDER = '5a1e0000-0000-4000-8000-000000000003';
const SPACE = '5bace000-0000-4000-8000-000000000099';

const NAMES: Readonly<Record<string, string>> = {
  [HOST]: 'avery',
  [GUEST]: 'robin_42',
  [OUTSIDER]: 'sam',
};

const GAMES: readonly GameClientDefinition[] = [
  {
    id: 'example-puzzle',
    title: 'Path Puzzles',
    bots: false,
  },
  {
    id: 'example-board-hill',
    title: 'Board Arena: Hill',
    mode: { game: 'Board Arena', name: 'Hill' },
    bots: true,
  },
];

type Room = SpaceOpenRoomEntry['room'];
type ViewerRole = 'host' | 'guest' | 'outsider';

function roomWith(args: {
  readonly roster: readonly RoomActor[];
  readonly joined: readonly string[];
  readonly selectedGame: string | null;
  readonly screen?: string | undefined;
}): Promise<Room> {
  const screen =
    args.screen ?? (args.selectedGame === null ? GAME_HOME_SCREEN : 'vs-bot');
  const state = {
    ...GamesRoomAttr.selected(args.selectedGame),
    ...GamesRoomAttr.screen(screen),
    ...SpaceMembersRoomAttr.seats(
      Object.fromEntries(
        args.joined.map((id) => [id, { joinedAt: TWELVE_MINUTES_AGO }])
      )
    ),
  };
  return openSpaceRoom(SPACE, {
    state: readable(
      () => state,
      () => () => {}
    ),
    roster: readable(
      () => args.roster,
      () => () => {}
    ),
    status: readable(
      () => ({
        ...OFFLINE_STATUS,
        isConnected: true,
        isSynced: true,
        hasRoster: true,
      }),
      () => () => {}
    ),
  });
}

function profileRows(query: Sql<unknown>): readonly Record<string, unknown>[] {
  const id = query.values.find((value) => typeof value === 'string');
  const username = typeof id === 'string' ? NAMES[id] : undefined;
  return username === undefined
    ? []
    : [{ id, username, avatar_config: null, account_kind: null }];
}

function localRows(
  query: Sql<unknown>,
  viewerRole: ViewerRole
): readonly Record<string, unknown>[] {
  if (/FROM spaces AS s\s+INNER JOIN profile/.test(query.sql))
    return [{ username: NAMES[HOST] }];
  if (/FROM spaces\b/.test(query.sql))
    return [
      {
        id: SPACE,
        title: 'avery’s space',
        host_id: null,
        created_at: TWELVE_MINUTES_AGO,
        stopped_at: null,
        visibility: 'public',
        host_account_id: null,
        host_member_id: HOST,
        is_open: viewerRole === 'host' ? 1 : 0,
        is_member: viewerRole === 'outsider' ? 0 : 1,
      },
    ];
  if (/FROM profile\b/.test(query.sql)) return profileRows(query);
  return [];
}

function localData(
  viewerRole: ViewerRole,
  onWatch?: (sql: string) => void
): SyncEngine {
  return syncEngineDouble({
    watch: watchRows((query: Sql<unknown>) => {
      onWatch?.(query.sql);
      return {
        rows: () => localRows(query, viewerRole),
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

function HeldRoom(props: { readonly room: Room | null }): JSX.Element {
  const setEntry = useSpaceOpenRoomsRegistry();
  createEffect(
    () => props.room,
    (room) => {
      if (room === null) return undefined;
      setEntry(SPACE, {
        room,
        admitted: true,
        clientId: 'this-device',
        isCurrent: () => true,
      });
      return () => setEntry(SPACE, null);
    }
  );
  return null;
}

function chooseFromMenu(spaceId: string, entry: string): void {
  if (screen.queryByTestId(entry) === null) openMenu(spaceId);
  fireEvent.click(screen.getByTestId(entry));
  flush();
}

function openMenu(spaceId: string): void {
  fireEvent.click(screen.getByTestId(SpaceCardTestIds.menu(spaceId)));
  flush();
}

async function mountLiveTile(args: {
  readonly viewer: string;
  readonly role: ViewerRole;
  readonly room: Room | null;
  readonly actions?: SpaceCardQuickActions | undefined;
  readonly onWatch?: (sql: string) => void;
}): Promise<HTMLElement> {
  const store = new SecureStorageStore({
    getItem: () => Promise.resolve(args.viewer),
    setItem: () => Promise.resolve(),
    deleteItem: () => Promise.resolve(),
  });
  const time = createHarnessClock({ startMs: NOW_MS });
  function LiveTile(): JSX.Element {
    const space = useSpaceCardData(() => SPACE);
    return (
      <SpacesList
        spaces={[space()]}
        onOpenSpace={() => undefined}
        cardActions={args.actions}
      />
    );
  }
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext
        viewport={{ width: 1280, height: 800 }}
        destination={{
          push: () => undefined,
          replace: () => undefined,
          back: () => undefined,
          canGoBack: () => false,
        }}
      >
        <IdProvider createId={() => args.viewer} random={() => 0.5}>
          <SecureStorageStoreProvider value={store}>
            <SyncEngineProvider value={localData(args.role, args.onWatch)}>
              <ModerationProvider rules={shippedModerationRules()}>
                <GamesRegistryProvider value={GAMES}>
                  <SpaceOpenRoomsStoreProvider>
                    <HeldRoom room={args.room} />
                    <LiveTile />
                  </SpaceOpenRoomsStoreProvider>
                </GamesRegistryProvider>
              </ModerationProvider>
            </SyncEngineProvider>
          </SecureStorageStoreProvider>
        </IdProvider>
      </TaskContext>
    </ClockProvider>
  ));
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  flush();
  return container;
}

test('a space card observes its metadata and permission policy once each', async () => {
  const queries: string[] = [];
  await mountLiveTile({
    viewer: HOST,
    role: 'host',
    room: null,
    onWatch: (sql) => queries.push(sql),
  });
  expect(
    queries.filter((sql) => /SELECT id, title, host_id/.test(sql))
  ).toHaveLength(1);
  expect(
    queries.filter((sql) => /FROM\s+client_config\b/.test(sql))
  ).toHaveLength(1);
});

test("a desktop space card shows the game being played, who is in it, when it started, and the host's actions in its menu", async () => {
  const room = await roomWith({
    roster: [
      { id: HOST, clientId: 'away:host-device' },
      { id: GUEST, clientId: 'guest-device' },
    ],
    joined: [GUEST],
    selectedGame: 'example-board-hill',
  });
  const stopped: string[] = [];
  const renamed: string[] = [];
  const copied: string[] = [];
  const container = await mountLiveTile({
    viewer: HOST,
    role: 'host',
    room,
    actions: {
      onStop: (id) => stopped.push(id),
      onLeave: () => undefined,
      onRename: (id) => renamed.push(id),
      onCopyLink: (id) => {
        copied.push(id);
      },
    },
  });
  expect(
    (await screen.findByTestId(SpaceCardTestIds.game(SPACE))).textContent
  ).toContain('Board Arena');
  expect(
    (await screen.findByTestId(SpaceCardTestIds.startedAt(SPACE))).textContent
  ).toContain('Started 12m ago');
  expect(container.textContent).toContain('robin_42');
  expect(container.textContent).not.toContain('Hosted by you');
  expect(screen.queryByTestId(SpaceCardTestIds.stop(SPACE))).toBeNull();

  await screen.findByTestId(SpaceCardTestIds.menu(SPACE));
  openMenu(SPACE);
  expect(screen.queryByTestId(SpaceCardTestIds.leave(SPACE))).toBeNull();
  chooseFromMenu(SPACE, SpaceCardTestIds.stop(SPACE));
  chooseFromMenu(SPACE, SpaceCardTestIds.rename(SPACE));
  chooseFromMenu(SPACE, SpaceCardTestIds.copyLink(SPACE));
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
  expect(stopped).toEqual([SPACE]);
  expect(renamed).toEqual([SPACE]);
  expect(copied).toEqual([SPACE]);
});

test('a live space on the main menu omits the game tag even when a previous game is remembered', async () => {
  const room = await roomWith({
    roster: [{ id: HOST, clientId: 'away:host-device' }],
    joined: [],
    selectedGame: 'example-board-hill',
    screen: GAME_HOME_SCREEN,
  });
  const container = await mountLiveTile({
    viewer: HOST,
    role: 'host',
    room,
  });
  expect(
    container.querySelector(`[data-testid="${SpaceCardTestIds.game(SPACE)}"]`)
  ).toBeNull();
});

test('a live space with no selected game omits the game tag while still showing when it started', async () => {
  const room = await roomWith({
    roster: [{ id: HOST, clientId: 'away:host-device' }],
    joined: [],
    selectedGame: null,
  });
  const container = await mountLiveTile({
    viewer: HOST,
    role: 'host',
    room,
  });
  expect(
    container.querySelector(`[data-testid="${SpaceCardTestIds.game(SPACE)}"]`)
  ).toBeNull();
  expect(
    container.querySelector(
      `[data-testid="${SpaceCardTestIds.startedAt(SPACE)}"]`
    )?.textContent
  ).toContain('Started 12m ago');
});

test('useSpaceCardData grants Leave to a joined guest and no exit action to an outsider', async () => {
  const left: string[] = [];
  await mountLiveTile({
    viewer: GUEST,
    role: 'guest',
    room: null,
    actions: {
      onStop: () => undefined,
      onLeave: (id) => left.push(id),
      onRename: () => undefined,
      onCopyLink: () => undefined,
    },
  });
  await screen.findByTestId(SpaceCardTestIds.menu(SPACE));
  openMenu(SPACE);
  expect(screen.queryByTestId(SpaceCardTestIds.stop(SPACE))).toBeNull();
  expect(screen.queryByTestId(SpaceCardTestIds.rename(SPACE))).toBeNull();
  chooseFromMenu(SPACE, SpaceCardTestIds.leave(SPACE));
  expect(left).toEqual([SPACE]);

  cleanup();
  await mountLiveTile({
    viewer: OUTSIDER,
    role: 'outsider',
    room: null,
    actions: {
      onStop: () => undefined,
      onLeave: () => undefined,
      onRename: () => undefined,
      onCopyLink: () => undefined,
    },
  });
  await screen.findByTestId(SpaceCardTestIds.menu(SPACE));
  openMenu(SPACE);
  expect(screen.getByTestId(SpaceCardTestIds.copyLink(SPACE))).toBeTruthy();
  expect(screen.queryByTestId(SpaceCardTestIds.stop(SPACE))).toBeNull();
  expect(screen.queryByTestId(SpaceCardTestIds.leave(SPACE))).toBeNull();
  expect(screen.queryByTestId(SpaceCardTestIds.rename(SPACE))).toBeNull();
});
