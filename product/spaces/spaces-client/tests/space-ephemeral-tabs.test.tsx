import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { OFFLINE_STATUS, readable } from '@platform/room-client/room-client';
import {
  assertRoomModuleName,
  type RoomActor,
  type RoomState,
} from '@platform/room-shared/types';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import {
  Observation,
  SampleAction,
} from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import type { SpaceCardData } from '@product/collab-ui-client/space-directory';
import {
  preloadSpaceCards,
  SpaceCardTestIds,
} from '@product/collab-ui-client/testing';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { GameVisit } from '@product/space-ui-client/testing';
import {
  LeaveSpaceModalProvider,
  useRequestLeaveSpace,
} from '@product/spaces-client/leave-space-modal-provider';
import { SpaceControlSession } from '@product/spaces-client/space-device-control-bar';
import { SpaceIdleAutoCloseManager } from '@product/spaces-client/space-idle-auto-close';
import { SpaceManagementView } from '@product/spaces-client/space-management-view';
import {
  SpaceModuleProvider,
  type SpaceRoomModule,
} from '@product/spaces-client/space-module-context';
import type { SpaceOpenRoomEntry } from '@product/spaces-client/space-open-rooms-store';
import {
  SpaceOpenRoomsStoreProvider,
  useSpaceOpenRooms,
  useSpaceOpenRoomsRegistry,
} from '@product/spaces-client/space-open-rooms-store';
import { SpacesList } from '@product/spaces-client/spaces-list';
import { SpacesScreenView } from '@product/spaces-client/spaces-screen-view';
import {
  FRIEND_SPACE,
  HOSTED_SPACE,
} from '@product/spaces-client/spaces-story.example';
import {
  StopSpaceModalProvider,
  useRequestStopSpace,
} from '@product/spaces-client/stop-space-modal-provider';
import { SPACE_ROOM_NAME } from '@product/spaces-client/use-space-room-selector';
import { ClassroomBoard, startLesson } from '@product/spaces-shared/games';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { createSpaceModule } from '@product/spaces-shared/space-module';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, flush, OBSERVE } from 'solid-js';
import { openSpaceRoom } from './open-space-room';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

const HOST_ID = '5a1e0000-0000-4000-8000-000000000001';
const GUEST_ID = '5a1e0000-0000-4000-8000-000000000002';
const SPACE_ID = '5bace000-0000-4000-8000-000000000077';

beforeAll(async () => {
  await preloadSpaceCards();
});

afterEach(cleanup);

const PREVIEW_CARD: SpaceCardData = {
  ...HOSTED_SPACE,
  gameTitle: 'Chess',
  modeLabel: 'Play with friends',
  statusKind: 'playing',
  statusLabel: 'In progress',
  controlState: 'controlling',
  realtime: true,
  canStop: true,
};

test.each([390, 1280])(
  'spaces grid renders preview cards with mode, game, status, control pill, hover-subscribe, and direct close at %ipx',
  (width) => {
    const hovered: Array<[string, boolean]> = [];
    const toggled: string[] = [];
    const closed: string[] = [];
    const { clock, timers } = createHarnessClock();
    const { container } = renderWithI18n(() => (
      <ClockProvider clock={clock} timers={timers}>
        <TaskContext scope="content" viewport={{ width, height: 844 }}>
          <SpacesList
            spaces={[PREVIEW_CARD, FRIEND_SPACE]}
            onOpenSpace={() => undefined}
            cardActions={{
              onClose: (id) => closed.push(id),
              onPreviewHover: (id, active) => hovered.push([id, active]),
              onToggleSubscribe: (id) => toggled.push(id),
            }}
          />
        </TaskContext>
      </ClockProvider>
    ));

    const lobbyCard = container.querySelector(
      `[data-testid="${Handles.spaceLobbyCard(PREVIEW_CARD.spaceId)}"]`
    );
    expect(lobbyCard?.closest('[data-component="Grid"]')).not.toBeNull();
    expect(
      screen.getByTestId(SpaceCardTestIds.game(PREVIEW_CARD.spaceId))
        .textContent
    ).toContain('Chess');
    expect(
      screen.getByTestId(SpaceCardTestIds.mode(PREVIEW_CARD.spaceId))
        .textContent
    ).toBe('Play with friends');
    expect(
      screen.getByTestId(SpaceCardTestIds.status(PREVIEW_CARD.spaceId))
        .textContent
    ).toBe('In progress');
    expect(
      screen.getByTestId(SpaceCardTestIds.control(PREVIEW_CARD.spaceId))
        .textContent
    ).toBe('In control');

    const preview = screen.getByTestId(
      SpaceCardTestIds.preview(PREVIEW_CARD.spaceId)
    );
    fireEvent.pointerEnter(preview);
    fireEvent.pointerLeave(preview);
    expect(hovered).toEqual([
      [PREVIEW_CARD.spaceId, true],
      [PREVIEW_CARD.spaceId, false],
    ]);

    fireEvent.click(
      screen.getByTestId(SpaceCardTestIds.liveToggle(PREVIEW_CARD.spaceId))
    );
    expect(toggled).toEqual([PREVIEW_CARD.spaceId]);

    fireEvent.click(
      screen.getByTestId(SpaceCardTestIds.close(PREVIEW_CARD.spaceId))
    );
    expect(closed).toEqual([PREVIEW_CARD.spaceId]);
  }
);

test('SpacesScreenView renders only user spaces with no filter tabs and no sign-in CTA', async () => {
  const { clock, timers } = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="application" viewport={{ width: 1280, height: 800 }}>
        <SpacesScreenView
          status="ready"
          hostedCount={1}
          spaces={[PREVIEW_CARD]}
          renderGames={() => <div>Games catalog</div>}
          showDiscover
          accountAction={<div>Sign in to save your progress</div>}
          onStartSpace={() => Promise.resolve()}
          onOpenSpace={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));

  expect(
    await screen.findByTestId(Handles.spaceLobbyCard(PREVIEW_CARD.spaceId))
  ).toBeTruthy();
  expect(screen.queryByRole('tablist')).toBeNull();
  expect(screen.queryByText('Games')).toBeNull();
  expect(screen.queryByText('Discover')).toBeNull();
  expect(screen.queryByText('Sign in to save your progress')).toBeNull();
});

test('SpaceBar keeps Back with destination label on left, hides Stop from top bar, and places Stop inside Settings', () => {
  const { clock, timers } = createHarnessClock();
  let stopped = 0;
  let closed = 0;
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="application" viewport={{ width: 1280, height: 800 }}>
        <GameVisit back={() => {}}>
          <Observation>Board</Observation>
        </GameVisit>
        <SpaceManagementView
          visible
          page={{ area: 'settings', tab: 'general' }}
          onNavigate={() => undefined}
          onClose={() => {
            closed += 1;
          }}
          people={<div>Roster</div>}
          spaceName="Friday chess"
          canManage
          onStop={() => {
            stopped += 1;
          }}
        />
      </TaskContext>
    </ClockProvider>
  ));

  const backButton = screen.getByRole('button', { name: /back/i });
  expect(backButton.textContent).toContain('Spaces');

  fireEvent.click(screen.getByTestId(Handles.spaceStop));
  expect(closed).toBe(1);
  expect(stopped).toBe(1);
});

test('multi-device controlling session offers Spectate toggle in SpaceBar, and released state offers Take control', () => {
  const { clock, timers } = createHarnessClock();
  const [following, setFollowing] = createSignal(false);
  const [released, setReleased] = createSignal(false);
  const [multiDevice, setMultiDevice] = createSignal(false);
  let releases = 0;
  let takes = 0;
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="content" viewport={{ width: 1280, height: 800 }}>
        <SpaceControlSession
          online
          multiDevice={multiDevice()}
          following={following()}
          controlReleased={released()}
          onTakeControl={() => {
            takes += 1;
          }}
          onReleaseControl={() => {
            releases += 1;
          }}
        >
          <GameVisit back={() => {}}>
            <Observation>Board</Observation>
          </GameVisit>
        </SpaceControlSession>
      </TaskContext>
    </ClockProvider>
  ));

  expect(screen.queryByTestId('space-release-control')).toBeNull();

  setMultiDevice(true);
  flush();
  fireEvent.click(screen.getByTestId('space-release-control'));
  expect(releases).toBe(1);

  setFollowing(true);
  setReleased(true);
  flush();
  expect(screen.getByText('Control released')).toBeTruthy();
  expect(screen.getByText('No device is in control.')).toBeTruthy();
  fireEvent.click(screen.getByTestId('space-control-toggle'));
  expect(takes).toBe(1);
});

async function makeRoom(args: {
  readonly state: RoomState;
  readonly roster: readonly RoomActor[];
}): Promise<SpaceOpenRoomEntry['room']> {
  return openSpaceRoom(SPACE_ID, {
    state: readable(
      () => args.state,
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

function createCloseEnvEngine() {
  return syncEngineDouble({
    watch: watchRows((query) => ({
      rows: () =>
        /\bFROM\s+spaces\b/.test(query.sql)
          ? [
              {
                id: SPACE_ID,
                title: 'Friday chess',
                host_id: null,
                created_at: '2026-12-09T05:00:00.000Z',
                stopped_at: null,
                visibility: 'public',
                host_account_id: null,
                host_member_id: HOST_ID,
                is_open: 1,
                is_member: 1,
              },
            ]
          : [],
      hydrated: () => true,
      subscribe: () => () => undefined,
    })),
    mutationFeedback: () => answeredEmpty(),
    subscribeQuery: settledQuerySubscription,
  });
}

function RegisterRoom(props: {
  readonly room: SpaceOpenRoomEntry['room'] | null;
  readonly clientId: string;
}): null {
  const setEntry = useSpaceOpenRoomsRegistry();
  createEffect(
    () => props.room,
    (room) => {
      if (room === null) return undefined;
      setEntry(SPACE_ID, {
        room,
        admitted: true,
        clientId: props.clientId,
        isCurrent: () => true,
      });
      return () => setEntry(SPACE_ID, null);
    }
  );
  return null;
}

function mountCloseEnv(args: {
  readonly viewerId: string;
  readonly room: SpaceOpenRoomEntry['room'] | null;
  readonly clientId?: string;
  readonly children: () => JSX.Element;
}) {
  const { clock, timers } = createHarnessClock({ startMs: 10_000 });
  const store = new SecureStorageStore({
    getItem: async () => args.viewerId,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
  const engine = createCloseEnvEngine();
  const mutate = mock(async () => ({ ok: true as const, mutationId: 'mut-1' }));
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="application" viewport={{ width: 1280, height: 800 }}>
        <IdProvider createId={() => args.viewerId} random={() => 0.5}>
          <SecureStorageStoreProvider value={store}>
            <ModerationProvider rules={shippedModerationRules()}>
              <SyncEngineProvider value={engine}>
                <MutationClientContext
                  value={{
                    query: engine.db.query,
                    mutate,
                    drain: async () => undefined,
                  }}
                >
                  <SpaceOpenRoomsStoreProvider>
                    <RegisterRoom
                      room={args.room}
                      clientId={args.clientId ?? 'host-device'}
                    />
                    <StopSpaceModalProvider>
                      <LeaveSpaceModalProvider>
                        {args.children()}
                      </LeaveSpaceModalProvider>
                    </StopSpaceModalProvider>
                  </SpaceOpenRoomsStoreProvider>
                </MutationClientContext>
              </SyncEngineProvider>
            </ModerationProvider>
          </SecureStorageStoreProvider>
        </IdProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return { clock, timers, mutate };
}

function StopTrigger(props: { readonly onSuccess?: () => void }): JSX.Element {
  const stop = useRequestStopSpace();
  return (
    <SampleAction
      run={() =>
        stop(
          SPACE_ID,
          props.onSuccess ? { onSuccess: props.onSuccess } : undefined
        )
      }
    >
      Close
    </SampleAction>
  );
}

function LeaveTrigger(props: { readonly onSuccess?: () => void }): JSX.Element {
  const leave = useRequestLeaveSpace();
  return (
    <SampleAction
      run={() =>
        leave(
          SPACE_ID,
          props.onSuccess ? { onSuccess: props.onSuccess } : undefined
        )
      }
    >
      Leave
    </SampleAction>
  );
}

test('closing a solo empty hosted space happens immediately with no confirmation dialog', async () => {
  const room = await makeRoom({
    state: { ...SpaceMembersRoomAttr.hostMemberId(HOST_ID) },
    roster: [{ id: HOST_ID, clientId: 'host-device' }],
  });
  let closed = 0;
  const { mutate } = mountCloseEnv({
    viewerId: HOST_ID,
    room,
    children: () => (
      <StopTrigger
        onSuccess={() => {
          closed += 1;
        }}
      />
    ),
  });
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(closed).toBe(1));
  expect(mutate).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('closing a hosted space with another present user opens a warning dialog naming the risk', async () => {
  const room = await makeRoom({
    state: { ...SpaceMembersRoomAttr.hostMemberId(HOST_ID) },
    roster: [
      { id: HOST_ID, clientId: 'host-device' },
      { id: GUEST_ID, clientId: 'guest-device' },
    ],
  });
  const { mutate } = mountCloseEnv({
    viewerId: HOST_ID,
    room,
    children: () => <StopTrigger />,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(
    await screen.findByText(/1 other person will be kicked from this space/i)
  ).toBeTruthy();
  expect(mutate).not.toHaveBeenCalled();
});

test('closing a hosted space with active unsaved lesson progress warns before closing', async () => {
  const room = await makeRoom({
    state: {
      ...SpaceMembersRoomAttr.hostMemberId(HOST_ID),
      ...ClassroomBoard(startLesson('forks', 'run-1')),
    },
    roster: [{ id: HOST_ID, clientId: 'host-device' }],
  });
  mountCloseEnv({
    viewerId: HOST_ID,
    room,
    children: () => <StopTrigger />,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(
    await screen.findByText(/unsaved progress in this space will be lost/i)
  ).toBeTruthy();
});

test('a guest leaving an idle space with other people leaves immediately without warning', async () => {
  const room = await makeRoom({
    state: { ...SpaceMembersRoomAttr.hostMemberId(HOST_ID) },
    roster: [
      { id: HOST_ID, clientId: 'host-device' },
      { id: GUEST_ID, clientId: 'guest-device' },
    ],
  });
  let left = 0;
  const { mutate } = mountCloseEnv({
    viewerId: GUEST_ID,
    room,
    clientId: 'guest-device',
    children: () => (
      <LeaveTrigger
        onSuccess={() => {
          left += 1;
        }}
      />
    ),
  });
  fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
  await waitFor(() => expect(left).toBe(1));
  expect(mutate).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog')).toBeNull();
});

function IdlePreviewHarness(props: {
  readonly onAutoClose: (id: string) => void;
}): JSX.Element {
  const rooms = useSpaceOpenRooms();
  let unsubPreview: (() => void) | null = null;
  return (
    <>
      <SpaceIdleAutoCloseManager
        idleThresholdMs={60_000}
        onAutoClose={props.onAutoClose}
      />
      <SampleAction
        run={() => {
          unsubPreview = rooms.subscribePreview(SPACE_ID);
        }}
      >
        Sub
      </SampleAction>
      <SampleAction
        run={() => {
          unsubPreview?.();
          unsubPreview = null;
        }}
      >
        Unsub
      </SampleAction>
    </>
  );
}

test('auto-closes an idle empty space after the threshold, and pauses while preview-subscribed', async () => {
  const room = await makeRoom({
    state: { ...SpaceMembersRoomAttr.hostMemberId(HOST_ID) },
    roster: [{ id: HOST_ID, clientId: 'host-device' }],
  });
  const autoClosed: string[] = [];
  const { clock } = mountCloseEnv({
    viewerId: HOST_ID,
    room,
    children: () => (
      <IdlePreviewHarness onAutoClose={(id) => autoClosed.push(id)} />
    ),
  });
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  flush();

  fireEvent.click(screen.getByRole('button', { name: 'Sub' }));
  flush();
  clock.advance(120_000);
  flush();
  expect(autoClosed).toEqual([]);

  fireEvent.click(screen.getByRole('button', { name: 'Unsub' }));
  flush();
  expect(autoClosed).toEqual([SPACE_ID]);
});

test('does not auto-close an idle space when another user is present', async () => {
  const room = await makeRoom({
    state: { ...SpaceMembersRoomAttr.hostMemberId(HOST_ID) },
    roster: [
      { id: HOST_ID, clientId: 'host-device' },
      { id: GUEST_ID, clientId: 'guest-device' },
    ],
  });
  const autoClosed: string[] = [];
  const { clock } = mountCloseEnv({
    viewerId: HOST_ID,
    room,
    children: () => (
      <SpaceIdleAutoCloseManager
        idleThresholdMs={60_000}
        onAutoClose={(id) => {
          autoClosed.push(id);
        }}
      />
    ),
  });
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  flush();
  clock.advance(300_000);
  flush();
  expect(autoClosed).toEqual([]);
});

test('idle auto-close reads the space module in a tracking scope, not in its effect', async () => {
  if (!OBSERVE) throw new Error('missing development diagnostics');
  const untrackedReads: string[] = [];
  const stop = OBSERVE.diagnostics.subscribe((event) => {
    if (event.code === 'STRICT_READ_UNTRACKED')
      untrackedReads.push(event.message);
  });
  try {
    const room = await makeRoom({
      state: { ...SpaceMembersRoomAttr.hostMemberId(HOST_ID) },
      roster: [{ id: HOST_ID, clientId: 'host-device' }],
    });
    const [module, setModule] = createSignal<SpaceRoomModule>();
    const autoClosed: string[] = [];
    const { clock } = mountCloseEnv({
      viewerId: HOST_ID,
      room,
      children: () => (
        <SpaceModuleProvider value={module}>
          <SpaceIdleAutoCloseManager
            idleThresholdMs={60_000}
            onAutoClose={(id) => {
              autoClosed.push(id);
            }}
          />
        </SpaceModuleProvider>
      ),
    });
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    flush();
    // The module arrives after mount, as with deferred games; a held game
    // must then keep the idle space open.
    setModule({
      ...createSpaceModule(assertRoomModuleName(SPACE_ROOM_NAME), [], {
        now: () => 0,
        random: () => 0.5,
        authority: false,
      }),
      heldGame: () => ({ game: 'chess', screen: 'board' }),
    });
    flush();
    clock.advance(300_000);
    flush();
    expect(autoClosed).toEqual([]);
    expect(untrackedReads).toEqual([]);
  } finally {
    stop();
  }
});
