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

async function openPeople() {
  const id = HOSTED_SPACE.spaceId;
  const kv = new KvImplInMemory();
  await withRoot(() =>
    createLocalSoloSpaces(kv, () => AVERY.id).register(id, AVERY.id)
  );
  const { clock, timers } = createHarnessClock();
  const storage = new SecureStorageStore({
    getItem: async () => AVERY.id,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
  const engine = syncEngineDouble({
    watch: () => answeredEmpty(),
    subscribeQuery: settledQuerySubscription,
    mutationFeedback: () => answeredEmpty(),
  });
  const { client, calls } = fakeMutationClient();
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
                            <SpaceManagement
                              spaceId={id}
                              spaceName={HOSTED_SPACE.title}
                              page={{ area: 'people', tab: 'people' }}
                              onNavigate={() => undefined}
                              onClose={() => undefined}
                            />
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
  return { id, need, calls };
}

test('opening People leaves a space on the device until the host asks for a link', async () => {
  const { id, need, calls } = await openPeople();
  const prepare = screen.getByRole('button', { name: 'Prepare link' });
  expect(need).not.toHaveBeenCalled();
  expect(calls).toEqual([]);
  fireEvent.click(prepare);
  await waitFor(() => expect(need).toHaveBeenCalledWith('space-people'));
  expect(calls).toEqual([{ name: 'startSpace', args: { spaceId: id } }]);
  expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy();
  expect(screen.queryByTestId('toast')).toBeNull();
});
