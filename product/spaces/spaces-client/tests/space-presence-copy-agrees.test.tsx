import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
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
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { ActiveSpaces } from '@product/spaces-client/active-spaces';
import { MiniplayerSpaceSummary } from '@product/spaces-client/miniplayer-space-summary';
import type { SpaceJoinConnection } from '@product/spaces-client/space-join-screen-view';
import { SpaceJoinScreenView } from '@product/spaces-client/space-join-screen-view';
import type { SpaceOpenRoomEntry } from '@product/spaces-client/space-open-rooms-store';
import {
  SpaceOpenRoomsStoreProvider,
  useSpaceOpenRoomsRegistry,
} from '@product/spaces-client/space-open-rooms-store';
import { SpaceRoomProvider } from '@product/spaces-client/space-room-context';
import { SpacesList } from '@product/spaces-client/spaces-list';
import { useSpaceCardData } from '@product/spaces-client/use-space-card-data';
import { useSpaceDisplayTitle } from '@product/spaces-client/use-space-display-title';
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

afterEach(cleanup);

const HOST = '5a1e0000-0000-4000-8000-000000000001';
const FRIEND = '5a1e0000-0000-4000-8000-000000000002';
const VISITOR = '5a1e0000-0000-4000-8000-000000000003';
const SPACE = '5bace000-0000-4000-8000-000000000001';
const OTHER_SPACE = '5bace000-0000-4000-8000-000000000002';
const MASKED_SPACE = '5bace000-0000-4000-8000-000000000003';
const NAMES: Readonly<Record<string, string>> = {
  [HOST]: 'jordan_plays',
  [FRIEND]: 'robin_42',
  [VISITOR]: 'sam',
};

type Room = SpaceOpenRoomEntry['room'];

const HOST_IN_LOBBY: RoomActor = { id: HOST, clientId: 'away:host-device' };
const HOST_IN_SPACE: RoomActor = { id: HOST, clientId: 'host-device' };
const FRIEND_IN_SPACE: RoomActor = { id: FRIEND, clientId: 'friend-device' };

function roomWith(args: {
  readonly roster: readonly RoomActor[];
  readonly joined: readonly string[];
}): Promise<Room> {
  const state = {
    ...SpaceMembersRoomAttr.seats(
      Object.fromEntries(
        args.joined.map((id) => [id, { joinedAt: '2026-11-29T12:00:00.000Z' }])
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

function localRows(query: Sql<unknown>): readonly Record<string, unknown>[] {
  if (/FROM spaces AS s\s+INNER JOIN profile/.test(query.sql))
    return [{ username: NAMES[HOST] }];
  if (/FROM spaces\b/.test(query.sql)) {
    const id =
      [SPACE, OTHER_SPACE, MASKED_SPACE].find((value) =>
        query.values.includes(value)
      ) ?? SPACE;
    return [
      {
        id,
        title:
          id === MASKED_SPACE ? 'free coins at spam.gg' : 'Friday game night',
        host_id: null,
        created_at: '2026-11-29T12:00:00.000Z',
        ended_at: null,
        visibility: 'public',
        host_account_id: null,
        host_member_id: HOST,
        is_open: 1,
        is_member: 1,
      },
    ];
  }
  if (/FROM profile\b/.test(query.sql)) {
    const id = query.values.find((value) => typeof value === 'string');
    const username = typeof id === 'string' ? NAMES[id] : undefined;
    return username === undefined
      ? []
      : [{ id, username, avatar_config: null, account_kind: null }];
  }
  return [];
}

const ONLY_THE_HOST = /^\s*SELECT host_member_id FROM spaces\b/;

function localData(
  spaceIsRead: () => boolean = () => true,
  subscribeQuery: SyncEngine['subscribeQuery'] = settledQuerySubscription
): SyncEngine {
  const isRead = (query: Sql<unknown>) =>
    spaceIsRead() ||
    !/FROM spaces\b/.test(query.sql) ||
    ONLY_THE_HOST.test(query.sql);
  return syncEngineDouble({
    watch: watchRows((query) => ({
      rows: () => (isRead(query) ? localRows(query) : []),
      hydrated: () => isRead(query),
      subscribe: () => () => undefined,
    })),
    mutationFeedback: () => answeredEmpty(),
    subscribeQuery,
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

async function onDevice(
  viewer: string,
  room: Room | null,
  ui: () => JSX.Element,
  engine: SyncEngine = localData()
): Promise<HTMLElement> {
  const store = new SecureStorageStore({
    getItem: () => Promise.resolve(viewer),
    setItem: () => Promise.resolve(),
    deleteItem: () => Promise.resolve(),
  });
  const time = createHarnessClock();
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext
        viewport={{ width: 390, height: 844 }}
        destination={{
          push: () => undefined,
          replace: () => undefined,
          back: () => undefined,
          canGoBack: () => false,
        }}
      >
        <IdProvider createId={() => viewer} random={() => 0.5}>
          <SecureStorageStoreProvider value={store}>
            <SyncEngineProvider value={engine}>
              <ModerationProvider rules={shippedModerationRules()}>
                <SpaceOpenRoomsStoreProvider>
                  <HeldRoom room={room} />
                  {ui()}
                </SpaceOpenRoomsStoreProvider>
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

function LobbyCard(): JSX.Element {
  const space = useSpaceCardData(() => SPACE);
  return <SpacesList spaces={[space()]} onOpenSpace={() => undefined} />;
}

function Summary(): JSX.Element {
  const title = useSpaceDisplayTitle(SPACE);
  return <MiniplayerSpaceSummary spaceId={SPACE} title={title()} />;
}

function JoinScreen(props: {
  readonly connection: SpaceJoinConnection;
}): JSX.Element {
  return (
    <SpaceRoomProvider spaceId={SPACE}>
      <JoinInvitation connection={props.connection} />
    </SpaceRoomProvider>
  );
}

function JoinInvitation(props: {
  readonly connection: SpaceJoinConnection;
}): JSX.Element {
  const space = useSpaceCardData(() => SPACE);
  return (
    <SpaceJoinScreenView
      title={space().title}
      status="live"
      connection={props.connection}
      needsConnection={false}
      space={space()}
      canLeave={false}
      joinPending={false}
      joinDisabled={false}
      onJoin={() => Promise.resolve()}
      onLeave={() => undefined}
      onBackToSpaces={() => undefined}
      onRetry={() => Promise.resolve()}
    />
  );
}

function faces(container: HTMLElement): number {
  return container.querySelectorAll(
    '[data-component="AvatarGroup"] [data-component="Avatar"]'
  ).length;
}

function saysAboutPeople(container: HTMLElement): string[] {
  const text = container.textContent ?? '';
  return [
    'No guests yet',
    'No one else here',
    'person here',
    'people here',
  ].filter((phrase) => text.includes(phrase));
}

test.each([
  { viewer: FRIEND, verb: 'Leave' },
  { viewer: HOST, verb: 'Stop' },
])(
  '$verb uses the displayed title and distinguishes matching live spaces',
  async ({ viewer, verb }) => {
    const leave = mock((_id: string) => undefined);
    const stop = mock((_id: string) => undefined);
    await onDevice(viewer, null, () => (
      <ActiveSpaces
        spaceIds={[SPACE, OTHER_SPACE, MASKED_SPACE]}
        requestLeaveSpace={leave}
        requestStopSpace={stop}
      />
    ));
    fireEvent.click(
      screen.getByRole('button', { name: 'Show your 3 live spaces' })
    );
    flush();
    const first = await screen.findByRole('button', {
      name: `${verb} Friday game night (1 of 2)`,
    });
    const second = screen.getByRole('button', {
      name: `${verb} Friday game night (2 of 2)`,
    });
    expect(first.textContent).toBe(verb);
    expect(second.textContent).toBe(verb);
    expect(
      screen.getByRole('button', { name: `${verb} jordan_plays’s space` })
        .textContent
    ).toBe(verb);
    fireEvent.click(second);
    expect(leave.mock.calls).toEqual(viewer === FRIEND ? [[OTHER_SPACE]] : []);
    expect(stop.mock.calls).toEqual(viewer === HOST ? [[OTHER_SPACE]] : []);
  }
);

// regression: space-presence-copy-disagrees
test('a host in the lobby sees the guest who is in their space, on the card and in the miniplayer', async () => {
  const room = await roomWith({
    roster: [HOST_IN_LOBBY, FRIEND_IN_SPACE],
    joined: [FRIEND],
  });
  const card = await onDevice(HOST, room, () => <LobbyCard />);
  expect(card.textContent).not.toContain('Hosted by you');
  expect(saysAboutPeople(card)).toEqual([]);
  expect(faces(card)).toBe(1);
  cleanup();
  const miniplayer = await onDevice(HOST, room, Summary);
  expect(miniplayer.textContent).toContain('2 people here');
});

// regression: space-presence-copy-disagrees
test('once the guest steps out, the card and the miniplayer both say only the host is there', async () => {
  const room = await roomWith({ roster: [HOST_IN_LOBBY], joined: [FRIEND] });
  const card = await onDevice(HOST, room, () => <LobbyCard />);
  expect(saysAboutPeople(card)).toEqual(['No one else here']);
  expect(faces(card)).toBe(0);
  cleanup();
  const miniplayer = await onDevice(HOST, room, Summary);
  expect(miniplayer.textContent).toContain('1 person here');
});

// regression: space-presence-copy-disagrees
test('a friend who stepped out of a space they joined is never told nobody is in it', async () => {
  const card = await onDevice(FRIEND, null, () => <LobbyCard />);
  expect(card.textContent).toContain('Hosted by jordan_plays');
  expect(saysAboutPeople(card)).toEqual([]);
  cleanup();
  const miniplayer = await onDevice(FRIEND, null, Summary);
  expect(miniplayer.textContent).toContain('Hosted by jordan_plays');
  const byline = Array.from(miniplayer.querySelectorAll('p')).find((el) =>
    el.textContent?.includes('Hosted by jordan_plays')
  );
  expect(byline).toBeDefined();
  expect(byline?.className).not.toMatch(/truncate|line-clamp/);
  expect(saysAboutPeople(miniplayer)).toEqual([]);
});

// regression: space-presence-copy-disagrees
test('the join screen counts a live host among the people here', async () => {
  const room = await roomWith({ roster: [HOST_IN_SPACE], joined: [] });
  const screen = await onDevice(VISITOR, room, () => (
    <JoinScreen connection="ready" />
  ));
  expect(saysAboutPeople(screen)).toEqual(['person here']);
  expect(screen.textContent).toContain('1 person here');
  expect(
    screen.querySelector('[data-testid="space-join-guests"]')?.textContent
  ).toBe('jordan_plays');
  expect(faces(screen)).toBe(1);
});

// regression: space-presence-copy-disagrees
test('the join screen names the host and whoever else is in the space', async () => {
  const room = await roomWith({
    roster: [HOST_IN_SPACE, FRIEND_IN_SPACE],
    joined: [FRIEND],
  });
  const screen = await onDevice(VISITOR, room, () => (
    <JoinScreen connection="ready" />
  ));
  expect(screen.textContent).toContain('2 people here');
  expect(
    screen.querySelector('[data-testid="space-join-guests"]')?.textContent
  ).toBe('jordan_plays and 1 other');
});

// regression: space-presence-copy-disagrees
test('while the host is still being checked, the join screen does not say who is there', async () => {
  const screen = await onDevice(VISITOR, null, () => (
    <JoinScreen connection="loading" />
  ));
  expect(screen.textContent).toContain('Checking the host’s connection…');
  expect(saysAboutPeople(screen)).toEqual([]);
});

// regression: host-asked-for-as-their-own-guest
test('while a space is still being read, its card does not ask the server about its host', async () => {
  const asked: unknown[] = [];
  const engine = localData(
    () => false,
    (_name, args) => {
      asked.push(args);
      return settledQuerySubscription();
    }
  );
  const room = await roomWith({ roster: [HOST_IN_LOBBY], joined: [] });
  await onDevice(HOST, room, () => <LobbyCard />, engine);
  expect(asked).toEqual([]);
});
