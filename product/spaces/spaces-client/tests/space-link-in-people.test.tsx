import { afterEach, expect, mock, test } from 'bun:test';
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
import { SpaceOpenRoomsStoreProvider } from '@product/spaces-client/space-open-rooms-store';
import { SpaceRoomProvider } from '@product/spaces-client/space-room-context';
import {
  AVERY,
  HOSTED_SPACE,
} from '@product/spaces-client/spaces-story.example';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { fakeMutationClient, withRoot } from './solo-space-doubles';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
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
  return { kv, storage };
}

async function openPeople(
  outcome: () => Promise<'confirmed' | 'rejected' | 'pending'>,
  area: 'people' | 'settings' = 'people'
) {
  const id = HOSTED_SPACE.spaceId;
  const { kv, storage } = await hostingDevice(id);
  const { clock, timers } = createHarnessClock();
  const engine = syncEngineDouble({
    mutationOutcome: outcome,
    watch: () => answeredEmpty(),
    subscribeQuery: settledQuerySubscription,
    mutationFeedback: () => answeredEmpty(),
  });
  const { client, calls } = fakeMutationClient();
  const admissions = createSpaceAdmissionsInFlight();
  const need = mock((_reason: string) => undefined);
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
                              <SpaceManagement
                                spaceId={id}
                                spaceName={HOSTED_SPACE.title}
                                page={{ area, tab: 'people' }}
                                onNavigate={() => undefined}
                                onClose={() => undefined}
                              />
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
  for (let turn = 0; turn < 10; turn++) await Promise.resolve();
  flush();
  return { id, need, calls, admissions, clock };
}

test('opening People leaves a space on the device until the host asks for a link', async () => {
  const response = Promise.withResolvers<'confirmed'>();
  const { id, need, calls } = await openPeople(() => response.promise);
  expect(screen.queryByRole('button', { name: 'Prepare link' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Invite people' }));
  const prepare = screen.getByRole('button', { name: 'Prepare link' });
  expect(need).not.toHaveBeenCalled();
  expect(calls).toEqual([]);
  fireEvent.click(prepare);
  await waitFor(() => expect(calls).toHaveLength(1));
  expect(calls).toEqual([{ name: 'startSpace', args: { spaceId: id } }]);
  expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull();
  response.resolve('confirmed');
  await screen.findByText('Link ready');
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
