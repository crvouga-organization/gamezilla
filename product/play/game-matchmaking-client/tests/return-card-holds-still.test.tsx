import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { Sql } from '@platform/sql-shared/sql';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-client/sync-status';
import type { RegisteredTurnGame } from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { ReturnToActiveGame } from '@product/game-matchmaking-client/return-to-game-offer';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import {
  AppGamesProvider,
  createDeferredGameRegistry,
  type GameRegistry,
} from '@product/spaces-client/games-provider';
import { cleanup } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { fakeSyncEngine } from './fake-sync-engine';
import {
  frameFixture,
  presentationFixture,
} from './multiplayer-presentation-fixture';

afterEach(cleanup);

const ME = '11111111-1111-4111-8111-111111111111';
const SAM = '22222222-2222-4222-8222-222222222222';
const KIM = '33333333-3333-4333-8333-333333333333';
const LEE = '44444444-4444-4444-8444-444444444444';
const NAMES: Readonly<Record<string, string>> = {
  [ME]: 'me',
  [SAM]: 'sam',
  [KIM]: 'kim',
  [LEE]: 'lee',
};

const turnGame: RegisteredTurnGame = {
  rules: {
    id: 'stub-match',
    recognizes: (position) => position.startsWith('stub:'),
    initial: () => 'stub:0',
    play: () => null,
    replay: () => 'stub:0',
    legal: () => [],
    canWin: () => true,
    moves: () => [],
  },
  capabilities: {
    history: { record: () => '' },
    matchmaking: {
      namespace: 'stub-match/',
      notice: { side: (side) => side, ending: () => undefined },
    },
  },
};

const registry: GameRegistry = {
  games: [
    {
      id: 'stub-match',
      registration: turnGame,
      turnGame,
      commandRouters: [],
      eventRouters: [],
      recoverEffects: () => [],
    },
  ],
  clients: [
    {
      id: 'stub-match',
      title: 'Stub Match',
      bots: false,
      presentation: {
        ...presentationFixture(frameFixture()),
        id: 'stub-match',
        name: () => 'Stub Match',
      },
      MainMenu: () => null,
    },
  ],
};

const NO_ROUTES = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

type Row = Readonly<Record<string, unknown>>;

function match(changes: Row): Row {
  return {
    fen: 'stub:1',
    pgn: '',
    time_control: 'stub-match/5+0',
    turn: ME,
    white_id: ME,
    black_id: SAM,
    red_id: null,
    blue_id: null,
    ...changes,
  };
}

function createDevice(firstMatch: Row) {
  let ongoing = firstMatch;
  let namesKnown = false;
  const listeners = new Set<() => void>();
  const profilesIn = (values: readonly unknown[]): Row[] =>
    values
      .filter((value) => typeof value === 'string' && value in NAMES)
      .map((id) => ({
        id,
        username: NAMES[String(id)],
        deleted_at: null,
      }));
  const engine = Object.assign(
    fakeSyncEngine({
      subscribeQuery: () => ({
        unsubscribe: () => undefined,
        waitForFirstSync: async () => undefined,
      }),
      mutationFeedback: () => ({
        getSnapshot: () => [],
        getHydrated: () => true,
        subscribe: () => () => undefined,
      }),
      status: {
        getSnapshot: () => INITIAL_SYNC_STATUS,
        subscribe: () => () => undefined,
      },
    }),
    {
      watch: (query: Sql<Record<string, unknown>>) => {
        const ofProfiles = query.sql.includes('FROM profile');
        return {
          getSnapshot: () => {
            if (query.sql.includes('FROM chess_multiplayer_games'))
              return [ongoing];
            return ofProfiles && namesKnown ? profilesIn(query.values) : [];
          },
          getHydrated: () => !ofProfiles || namesKnown,
          subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
        };
      },
    }
  );
  const settle = async (): Promise<void> => {
    for (const listener of [...listeners]) listener();
    for (let turn = 0; turn < 16; turn += 1) await Promise.resolve();
    flush();
  };
  return {
    engine,
    settle,
    namesArrive: () => {
      namesKnown = true;
      return settle();
    },
    moves: (changes: Row) => {
      ongoing = match(changes);
      return settle();
    },
  };
}

async function openCard(firstMatch: Row) {
  const device = createDevice(firstMatch);
  const time = createHarnessClock();
  const store = new SecureStorageStore({
    getItem: () => Promise.resolve(ME),
    setItem: () => Promise.resolve(),
    deleteItem: () => Promise.resolve(),
  });
  const games = createDeferredGameRegistry(() => Promise.resolve(registry));
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <IdProvider createId={() => ME} random={() => 0.5}>
        <SecureStorageStoreProvider value={store}>
          <SyncEngineProvider value={device.engine}>
            <ModerationProvider rules={shippedModerationRules()}>
              <AppGamesProvider registry={games}>
                <TaskContext scope="application" destination={NO_ROUTES}>
                  <ReturnToActiveGame />
                </TaskContext>
              </AppGamesProvider>
            </ModerationProvider>
          </SyncEngineProvider>
        </SecureStorageStoreProvider>
      </IdProvider>
    </ClockProvider>
  ));
  await device.settle();
  await device.settle();
  return {
    ...device,
    card: () => view.queryByTestId('return-to-game'),
    button: () => view.queryByRole('button'),
    lines: () =>
      view.queryByTestId('return-to-game')?.querySelectorAll('span, p').length,
  };
}

// regression: return-card-moves-while-a-match-runs
test('the way back to a match appears once, with the name of the opponent on it', async () => {
  const page = await openCard(match({}));
  expect(page.card()).toBeNull();
  await page.namesArrive();
  expect(page.card()?.textContent).toContain('Stub Match with sam');
  expect(page.card()?.textContent).toContain('Your move');
});

// regression: return-card-moves-while-a-match-runs
test('the way back keeps its button and its lines at every move of the match', async () => {
  const page = await openCard(match({}));
  await page.namesArrive();
  const before = { button: page.button(), lines: page.lines() };
  expect(before.button).not.toBeNull();
  await page.moves({ turn: SAM, pgn: 'a' });
  expect(page.card()?.textContent).not.toContain('Your move');
  expect(page.button()).toBe(before.button);
  expect(page.lines()).toBe(before.lines);
  await page.moves({ turn: ME, pgn: 'a b' });
  expect(page.card()?.textContent).toContain('Your move');
  expect(page.button()).toBe(before.button);
  expect(page.lines()).toBe(before.lines);
});

test('a match of four is not named after one of the others', async () => {
  const page = await openCard(
    match({ turn: KIM, red_id: KIM, blue_id: LEE })
  );
  await page.namesArrive();
  expect(page.card()?.textContent).toContain('Stub Match');
  expect(page.card()?.textContent).not.toContain('Stub Match with');
  await page.moves({ turn: ME, red_id: KIM, blue_id: LEE });
  expect(page.card()?.textContent).toContain('Your move');
});
