import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { IdProvider } from '@platform/uuid-client/solid';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { GamesRegistryProvider } from '@product/spaces-client/games-registry-context';
import { useSpaceFeedWords } from '@product/spaces-client/use-space-feed-words';
import type { SpaceFeedEvent } from '@product/spaces-shared/space-feed';
import { cleanup } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import {
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

afterEach(cleanup);

const ME = '5a1e0000-0000-4000-8000-000000000071';
const AVERY = '5a1e0000-0000-4000-8000-000000000072';

async function readTo(events: readonly SpaceFeedEvent[]) {
  const items = events.map((event, index) => ({
    id: `${String(index)}:0`,
    seq: index,
    at: null,
    actorId: null,
    event,
  }));
  const store = new SecureStorageStore({
    getItem: () => Promise.resolve(ME),
    setItem: () => Promise.resolve(),
    deleteItem: () => Promise.resolve(),
  });
  await store.hydrate(LAST_LOCAL_ACCOUNT_ID_KEY);
  const engine = syncEngineDouble({
    watch: watchRows(() => ({
      hydrated: () => true,
      rows: () => [{ id: AVERY, username: 'avery' }],
      subscribe: () => () => undefined,
    })),
    subscribeQuery: settledQuerySubscription,
  });
  const { clock, timers } = createHarnessClock();
  let describe: ReturnType<typeof useSpaceFeedWords> | undefined;
  function Page() {
    describe = useSpaceFeedWords(() => items);
    return null;
  }
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <IdProvider createId={() => ME} random={() => 0.5}>
        <SecureStorageStoreProvider value={store}>
          <SyncEngineProvider value={engine}>
            <ModerationProvider rules={shippedModerationRules()}>
              <GamesRegistryProvider value={[]}>
                <Page />
              </GamesRegistryProvider>
            </ModerationProvider>
          </SyncEngineProvider>
        </SecureStorageStoreProvider>
      </IdProvider>
    </ClockProvider>
  ));
  flush();
  return items.map((item) => describe?.(item).text);
}

const thrownOut = (personId: string): SpaceFeedEvent => ({
  kind: 'game-ended',
  winnerIds: [],
  draw: true,
  reason: 'participant withdrew',
  endedBy: { personId, how: 'removed' },
});

// regression: activity-says-you-is-back
test('the viewer reads about themself the way one speaks to them', async () => {
  expect(
    await readTo([
      { kind: 'back', personId: ME },
      { kind: 'game-ready', personId: ME, ready: true },
      { kind: 'game-ready', personId: ME, ready: false },
      thrownOut(ME),
      { kind: 'removed', personId: ME, byId: AVERY },
      { kind: 'game-invited', personId: ME, byId: AVERY },
      { kind: 'game-invited', personId: AVERY, byId: ME },
    ])
  ).toEqual([
    "You're back",
    "You're ready",
    "You're not ready",
    'You were removed from the game. Nobody won.',
    'avery removed you',
    'avery invited you to the game',
    'You invited avery to the game',
  ]);
});

test('the same things about somebody else name them', async () => {
  expect(
    await readTo([
      { kind: 'back', personId: AVERY },
      { kind: 'game-ready', personId: AVERY, ready: true },
      { kind: 'game-ready', personId: AVERY, ready: false },
      thrownOut(AVERY),
      { kind: 'removed', personId: AVERY, byId: ME },
    ])
  ).toEqual([
    'avery is back',
    'avery is ready',
    'avery is not ready',
    'avery was removed from the game. Nobody won.',
    'You removed avery',
  ]);
});
