import { afterEach, expect, mock, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { ServerNeedSinkProvider } from '@product/app-env-client/server-need';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import {
  createLocalSoloSpaces,
  LocalSoloSpacesProvider,
} from '@product/spaces-client/local-solo-spaces';
import {
  createSpaceAdmissionsInFlight,
  SpaceAdmissionsInFlightContext,
} from '@product/spaces-client/space-admissions-in-flight';
import { SpaceManagement } from '@product/spaces-client/space-management';
import { SpaceManagementProvider } from '@product/spaces-client/space-management-context';
import { SpaceOpenRoomsStoreProvider } from '@product/spaces-client/space-open-rooms-store';
import { SpaceRoomProvider } from '@product/spaces-client/space-room-context';
import {
  type SpaceOverlays,
  useSpaceOverlays,
} from '@product/spaces-client/space-screen-overlays';
import {
  AVERY,
  HOSTED_SPACE,
} from '@product/spaces-client/spaces-story.example';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { flush, Show } from 'solid-js';
import { fakeMutationClient, withRoot } from './solo-space-doubles';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

afterEach(cleanup);

async function hostingDevice(id: string) {
  const kv = new KvImplInMemory();
  await withRoot(() =>
    createLocalSoloSpaces(kv, () => AVERY.id).register(id, AVERY.id)
  );
  const storage = new SecureStorageStore({
    getItem: async () => AVERY.id,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
  await storage.hydrate(LAST_LOCAL_ACCOUNT_ID_KEY);
  await storage.hydrate(SESSION_TOKEN_KEY);
  return { kv, storage };
}

type Admission = () => Promise<'confirmed' | 'rejected' | 'pending'>;
type Audience = {
  visibility: string | null;
  discoverable: boolean | number | null;
};

function hostingEngine(outcome: Admission, audience?: Audience) {
  return syncEngineDouble({
    mutationOutcome: outcome,
    watch: watchRows(({ sql }) => ({
      rows: () => {
        if (sql.includes('AS is_member') && sql.includes('FROM spaces')) {
          return [
            {
              host_member_id: AVERY.id,
              host_account_id: AVERY.id,
              stopped_at: null,
              deleted_at: null,
              is_open: 1,
              is_member: 1,
            },
          ];
        }
        return audience &&
          sql.includes('discoverable') &&
          sql.includes('FROM spaces')
          ? [audience]
          : [];
      },
      hydrated: () => true,
      subscribe: () => () => undefined,
    })),
    subscribeQuery: settledQuerySubscription,
    mutationFeedback: () => answeredEmpty(),
  });
}

function Management(props: { readonly ready: (room: SpaceOverlays) => void }) {
  const room = useSpaceOverlays();
  props.ready(room);
  return (
    <Show when={room.page()}>
      {(page) => (
        <SpaceManagement
          spaceId={HOSTED_SPACE.spaceId}
          spaceName={HOSTED_SPACE.title}
          page={page()}
          onNavigate={room.navigate}
          onClose={() => room.navigate(null)}
        />
      )}
    </Show>
  );
}

async function openPeople(
  outcome: Admission,
  area: 'people' | 'settings' | 'invite' = 'people',
  audience?: Audience
) {
  const id = HOSTED_SPACE.spaceId;
  const { kv, storage } = await hostingDevice(id);
  const { clock, timers } = createHarnessClock();
  const engine = hostingEngine(outcome, audience);
  const { client, calls } = fakeMutationClient();
  const admissions = createSpaceAdmissionsInFlight();
  const need = mock((_reason: string) => undefined);
  let overlays: SpaceOverlays | undefined;
  const ready = (room: SpaceOverlays) => {
    overlays = room;
  };
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="conversation" viewport={{ width: 390, height: 844 }}>
        <IdProvider createId={() => AVERY.id} random={() => 0.5}>
          <SecureStorageStoreProvider value={storage}>
            <KvProvider value={kv}>
              <SyncEngineProvider value={engine}>
                <MutationClientContext value={client}>
                  <ModerationProvider rules={shippedModerationRules()}>
                    <LocalSoloSpacesProvider>
                      <SpaceOpenRoomsStoreProvider>
                        <SpaceRoomProvider spaceId={id}>
                          <ServerNeedSinkProvider onNeed={need}>
                            <SpaceAdmissionsInFlightContext value={admissions}>
                              <SpaceManagementProvider spaceId={id}>
                                <Management ready={ready} />
                              </SpaceManagementProvider>
                            </SpaceAdmissionsInFlightContext>
                          </ServerNeedSinkProvider>
                        </SpaceRoomProvider>
                      </SpaceOpenRoomsStoreProvider>
                    </LocalSoloSpacesProvider>
                  </ModerationProvider>
                </MutationClientContext>
              </SyncEngineProvider>
            </KvProvider>
          </SecureStorageStoreProvider>
        </IdProvider>
      </TaskContext>
    </ClockProvider>
  ));
  const room = present(overlays, 'mounted room overlays');
  if (area === 'settings') room.navigate({ area, tab: 'people' });
  else if (area === 'invite') room.openSharing();
  else room.openMembers();
  flush();
  for (let turn = 0; turn < 10; turn++) await Promise.resolve();
  flush();
  return { id, need, calls, admissions, clock, room };
}

test('opening People leaves a space on the device until the host asks for a link', async () => {
  const response = Promise.withResolvers<'confirmed'>();
  const { id, need, calls } = await openPeople(() => response.promise);
  expect(screen.queryByRole('button', { name: 'Prepare link' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Invite people' }));
  const prepare = screen.getByRole('button', { name: 'Prepare link' });
  const guidance = /see this space on your other devices/i;
  expect(screen.getByText(guidance)).toBeTruthy();
  expect(need).not.toHaveBeenCalled();
  expect(calls).toEqual([]);
  fireEvent.click(prepare);
  await waitFor(() => expect(calls).toHaveLength(1));
  expect(calls).toEqual([{ name: 'startSpace', args: { spaceId: id } }]);
  expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull();
  response.resolve('confirmed');
  await screen.findByText('Link ready');
  expect(screen.queryByText(guidance)).toBeNull();
  expect(need).toHaveBeenCalledWith('space-people');
  expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy();
  expect(screen.queryByTestId('toast')).toBeNull();
});

test('a refused start in Settings keeps the link private until a successful retry', async () => {
  let refused = true;
  const { id, admissions, calls, need } = await openPeople(
    async () => (refused ? 'rejected' : 'confirmed'),
    'settings'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Invite people' }));
  fireEvent.click(screen.getByRole('button', { name: 'Prepare link' }));
  expect((await screen.findByTestId('toast')).textContent).toContain(
    "Couldn't prepare"
  );
  expect(admissions.get(id)).toBeNull();
  expect(need).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull();
  expect(screen.queryByText('Link ready')).toBeNull();
  refused = false;
  fireEvent.click(screen.getByTestId('toast-retry'));
  await screen.findByText('Link ready');
  expect(calls).toHaveLength(2);
  expect(screen.queryByTestId('toast')).toBeNull();
});

test('retrying a slow start checks the same admission instead of starting twice', async () => {
  let waiting = true;
  const { clock, calls, admissions, id } = await openPeople(async () =>
    waiting ? 'pending' : 'confirmed'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Invite people' }));
  fireEvent.click(screen.getByRole('button', { name: 'Prepare link' }));
  await waitFor(() => expect(admissions.get(id)).toBe('mut-1'));
  for (let turn = 0; turn < 41; turn++) {
    clock.advance(100);
    await Promise.resolve();
    await Promise.resolve();
  }
  await screen.findByTestId('toast-retry');
  expect(screen.queryByText('Link ready')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull();
  waiting = false;
  fireEvent.click(screen.getByTestId('toast-retry'));
  await screen.findByText('Link ready');
  expect(calls).toHaveLength(1);
  expect(screen.queryByTestId('toast')).toBeNull();
});

test('Share from the game opens only the invitation and closes to the game', async () => {
  const { room, calls, need } = await openPeople(
    async () => 'confirmed',
    'invite',
    {
      visibility: 'private',
      discoverable: true,
    }
  );
  const invite = screen.getByRole('dialog', { name: 'Invite people' });
  expect(invite).toHaveTextContent('This space is private.');
  expect(invite).not.toHaveTextContent('Anyone with the link');
  expect(invite).not.toHaveTextContent('Discover');
  expect(screen.queryByTestId(Handles.spaceMembersClose)).toBeNull();
  expect(screen.queryByRole('switch')).toBeNull();
  expect(calls).toEqual([]);
  expect(need).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId(Handles.spaceShareClose));
  flush();
  expect(room.page()).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('unknown link access never claims that anyone can join', async () => {
  await openPeople(async () => 'confirmed', 'invite', {
    visibility: null,
    discoverable: true,
  });
  const invite = screen.getByRole('dialog', { name: 'Invite people' });
  expect(invite).toHaveTextContent('The host must be online.');
  expect(invite).not.toHaveTextContent('Anyone with the link');
  expect(invite).not.toHaveTextContent('Discover');
});
