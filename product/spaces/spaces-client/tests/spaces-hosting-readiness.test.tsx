import { expect, test } from 'bun:test';
import { i18n } from '@lingui/core';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { assertProperty } from '@platform/property-shared/assert-property';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { ScreenActivityContext } from '@platform/solid-context-client/screen-activity';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-client/sync-status';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { preloadSpaceCards } from '@product/collab-ui-client/testing';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { SpaceOpenRoomsStoreProvider } from '@product/spaces-client/space-open-rooms-store';
import {
  preloadSpacesList,
  SpacesLobbyView,
} from '@product/spaces-client/spaces-lobby-view';
import { useSpacesLobby } from '@product/spaces-client/use-spaces-lobby';
import { Handles } from '@product/test-ids-shared/handles';
import { render, screen } from '@solidjs/testing-library';
import fc from 'fast-check';
import { type Accessor, createSignal, flush } from 'solid-js';
import { type LobbyReads, lobbyReads } from './lobby-reads';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
} from './sync-engine-double';

type Leaving = {
  readonly opening?: Accessor<boolean>;
  readonly active?: Accessor<boolean>;
};

function Lobby(props: { readonly opening: Accessor<boolean> }) {
  const lobby = useSpacesLobby(() => props.opening());
  return (
    <SpacesLobbyView
      status={lobby.status()}
      hostedCount={lobby.hostedCount()}
      spaces={lobby.spaces()}
      onOpenSpace={() => undefined}
    />
  );
}

function lobbyEngine(reads: LobbyReads): SyncEngine {
  return syncEngineDouble({
    watch: reads.watch,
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

function mountLobby(leaving: Leaving = {}) {
  const reads = lobbyReads();
  const engine = lobbyEngine(reads);
  const store = new SecureStorageStore({
    getItem: () => Promise.resolve('3fc88d81-b940-4129-a060-8c92b90421b2'),
    setItem: () => Promise.resolve(),
    deleteItem: () => Promise.resolve(),
  });
  const time = createHarnessClock();
  const view = render(() => (
    <I18nProvider i18n={i18n}>
      <TaskContext scope="content">
        <IdProvider
          createId={() => '22222222-2222-4222-8222-222222222222'}
          random={() => 0.5}
        >
          <SecureStorageStoreProvider value={store}>
            <SyncEngineProvider value={engine}>
              <ModerationProvider rules={shippedModerationRules()}>
                <ClockProvider clock={time.clock} timers={time.timers}>
                  <SpaceOpenRoomsStoreProvider>
                    <ScreenActivityContext
                      value={{ active: leaving.active ?? (() => true) }}
                    >
                      <Lobby opening={leaving.opening ?? (() => false)} />
                    </ScreenActivityContext>
                  </SpaceOpenRoomsStoreProvider>
                </ClockProvider>
              </ModerationProvider>
            </SyncEngineProvider>
          </SecureStorageStoreProvider>
        </IdProvider>
      </TaskContext>
    </I18nProvider>
  ));
  return { ...reads, dispose: () => view.unmount() };
}

function hostingCountText(count: number): string | null {
  if (count === 0) return null;
  return count === 1 ? 'Hosting 1 space' : `Hosting ${String(count)} spaces`;
}

async function identityResolved(): Promise<void> {
  await Promise.all([preloadSpaceCards(), preloadSpacesList()]);
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
}

function emptyLobbyShown(): boolean {
  return screen.queryByText('No spaces yet') !== null;
}

// regression: journey-hosting-count-hydration-race
test('the lobby answers only after its hosted-space count has hydrated', async () => {
  const lobby = mountLobby();
  await identityResolved();
  lobby.answerListEmpty();
  expect(screen.queryByTestId(Handles.spacesListReady)).toBeNull();
  lobby.answerHosted(1);
  expect(screen.getByTestId(Handles.spacesListReady)).toBeVisible();
  expect(screen.getByTestId(Handles.spacesHostingCount)).toHaveTextContent(
    'Hosting 1 space'
  );
  lobby.answerHosted(0);
  expect(screen.getByTestId(Handles.spacesListReady)).toBeVisible();
  expect(screen.queryByTestId(Handles.spacesHostingCount)).toBeNull();
  lobby.dispose();
});

// regression: lobby-empty-while-loading
test('the lobby never says there are no spaces before its list has answered', async () => {
  const lobby = mountLobby();
  await identityResolved();
  lobby.answerHosted(0);
  expect(emptyLobbyShown()).toBe(false);
  expect(screen.queryByTestId(Handles.spacesListReady)).toBeNull();
  lobby.answerListEmpty();
  expect(screen.getByTestId(Handles.spacesListReady)).toBeVisible();
  expect(emptyLobbyShown()).toBe(true);
  lobby.dispose();
});

test('an answered lobby reflects every hosting count, including zero', async () => {
  await assertProperty(
    'hydration distinguishes unknown hosting from an answered count',
    fc.asyncProperty(fc.nat(100), async (count) => {
      const lobby = mountLobby();
      try {
        await identityResolved();
        lobby.answerListEmpty();
        expect(screen.queryByTestId(Handles.spacesListReady)).toBeNull();
        lobby.answerHosted(count);
        expect(screen.getByTestId(Handles.spacesListReady)).toBeVisible();
        const hosting = screen.queryByTestId(Handles.spacesHostingCount);
        expect(hosting?.textContent ?? null).toBe(hostingCountText(count));
      } finally {
        lobby.dispose();
      }
    })
  );
});

// regression: lobby-changes-behind-an-opening-space
test('the lobby stays as it was from the press on New space until it is shown again', async () => {
  const [opening, setOpening] = createSignal(false);
  const [active, setActive] = createSignal(true);
  const lobby = mountLobby({ opening, active });
  try {
    await identityResolved();
    lobby.answerHosted(0);
    lobby.answerListEmpty();
    expect(emptyLobbyShown()).toBe(true);
    setOpening(true);
    flush();
    lobby.answerHosted(1);
    lobby.answerHostedCard();
    expect(emptyLobbyShown()).toBe(true);
    setActive(false);
    setOpening(false);
    flush();
    expect(emptyLobbyShown()).toBe(true);
    setActive(true);
    flush();
    expect(emptyLobbyShown()).toBe(false);
    expect(screen.getByText('Open')).toBeVisible();
  } finally {
    lobby.dispose();
  }
});

// regression: hosted-space-moves-at-boot
test('the first hosted card says Open while its detail reads are still empty', async () => {
  const lobby = mountLobby();
  try {
    await identityResolved();
    lobby.answerHosted(1);
    lobby.answerHostedCard();
    expect(screen.getByText('Open')).toBeVisible();
    expect(screen.queryByText('Shared with you')).toBeNull();
  } finally {
    lobby.dispose();
  }
});
