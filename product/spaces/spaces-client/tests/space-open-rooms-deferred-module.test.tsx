import { afterEach, expect, test } from 'bun:test';
import type { Sql } from '@platform/sql-shared/sql';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { Observation } from '@platform/ui-evidence-client/testing';
import {
  createDeferredGameRegistry,
  type GameRegistry,
  type GameRegistrySource,
} from '@product/spaces-client/games-provider';
import { SpaceOpenRoomsProvider } from '@product/spaces-client/space-open-rooms-context';
import { useSpaceOpenRoomEntry } from '@product/spaces-client/space-open-rooms-store';
import type { GameDefinition } from '@product/spaces-shared/game';
import { cleanup, render, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect, Errored } from 'solid-js';
import { OpenRoomsProviders, SPACE_ID, USER_ID } from './open-rooms-providers';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

afterEach(cleanup);

const stubGame: GameDefinition = {
  id: 'stub-game',
  commandRouters: [],
  eventRouters: [],
  recoverEffects: () => [],
};

function hostedSpaceEngine() {
  return syncEngineDouble({
    watch: watchRows((query: Sql<unknown>) => {
      let rows: readonly Record<string, unknown>[] = [];
      if (query.sql.includes('FROM spaces_open_sessions')) {
        rows = [{ space_id: SPACE_ID }];
      } else if (/\bFROM\s+spaces\b/.test(query.sql)) {
        rows = [
          {
            id: SPACE_ID,
            title: 'Hosted Space',
            host_id: USER_ID,
            created_at: '2026-12-08T00:00:00.000Z',
            ended_at: null,
            visibility: 'private',
            host_account_id: USER_ID,
            host_member_id: USER_ID,
            is_open: 1,
            is_member: 1,
          },
        ];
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

function mountHostedSpace(registry: GameRegistrySource) {
  const errors: unknown[] = [];
  let openedRoom = false;
  let transportCreations = 0;

  function RoomProbe(): JSX.Element {
    const entry = useSpaceOpenRoomEntry(() => SPACE_ID);
    createEffect(entry, (current) => {
      if (current !== null) openedRoom = true;
    });
    return null;
  }

  const view = render(() => (
    <Errored
      fallback={(error) => {
        errors.push(error());
        return <Observation testId="crashed">{String(error())}</Observation>;
      }}
    >
      <OpenRoomsProviders
        engine={hostedSpaceEngine()}
        createId={() => 'client-id-1'}
        registry={registry}
        onTransport={() => {
          transportCreations += 1;
        }}
      >
        <SpaceOpenRoomsProvider>
          <RoomProbe />
        </SpaceOpenRoomsProvider>
      </OpenRoomsProviders>
    </Errored>
  ));

  return {
    errors,
    openedRoom: () => openedRoom,
    transportCreations: () => transportCreations,
    unmount: () => view.unmount(),
  };
}

async function expectRoomOpened(mounted: ReturnType<typeof mountHostedSpace>) {
  await waitFor(() => expect(mounted.openedRoom()).toBe(true));
  expect(mounted.errors).toEqual([]);
  expect(mounted.transportCreations()).toBeGreaterThanOrEqual(1);
}

test('hosted open space waits for deferred SpaceModule instead of crashing on boot', async () => {
  const deferred = Promise.withResolvers<GameRegistry>();
  let loadCalls = 0;
  const registry = createDeferredGameRegistry(() => {
    loadCalls += 1;
    return deferred.promise;
  });

  const mounted = mountHostedSpace(registry);
  await waitFor(() => expect(loadCalls).toBe(1));
  expect(mounted.errors).toEqual([]);
  expect(mounted.transportCreations()).toBe(0);
  expect(mounted.openedRoom()).toBe(false);

  deferred.resolve({ games: [stubGame], clients: [] });
  await expectRoomOpened(mounted);
  expect(loadCalls).toBe(1);
  mounted.unmount();
});

test('eager empty game registry opens space without blocking', async () => {
  const mounted = mountHostedSpace({ games: [], clients: [] });
  await expectRoomOpened(mounted);
  mounted.unmount();
});
