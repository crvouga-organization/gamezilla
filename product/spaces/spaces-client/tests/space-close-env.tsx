import { mock } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Message } from '@platform/message-shared/message';
import { OFFLINE_STATUS, readable } from '@platform/room-client/room-client';
import type { RoomActor, RoomState } from '@platform/room-shared/types';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { LeaveSpaceModalProvider } from '@product/spaces-client/leave-space-modal-provider';
import type { SpaceOpenRoomEntry } from '@product/spaces-client/space-open-rooms-store';
import {
  SpaceOpenRoomsStoreProvider,
  useSpaceOpenRoomsRegistry,
} from '@product/spaces-client/space-open-rooms-store';
import { StopSpaceModalProvider } from '@product/spaces-client/stop-space-modal-provider';
import type { JSX } from '@solidjs/web';
import { createEffect } from 'solid-js';
import { openSpaceRoom } from './open-space-room';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

export const HOST_ID = '5a1e0000-0000-4000-8000-000000000001';
export const GUEST_ID = '5a1e0000-0000-4000-8000-000000000002';
export const SPACE_ID = '5bace000-0000-4000-8000-000000000077';

export async function makeRoom(args: {
  readonly state: RoomState;
  readonly roster: readonly RoomActor[];
  readonly waiting?: readonly Message[];
}): Promise<SpaceOpenRoomEntry['room']> {
  return openSpaceRoom(SPACE_ID, {
    state: readable(
      () => args.state,
      () => () => {}
    ),
    unconfirmed: readable(
      () =>
        (args.waiting ?? []).map((payload, index) => ({
          id: `waiting-${String(index)}`,
          payload,
          ts: 0,
        })),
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

export function mountCloseEnv(args: {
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
