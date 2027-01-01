import { afterEach, expect, mock, onTestFinished, spyOn, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import sql from '@platform/sql-shared/sql';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import * as user from '@product/auth-client/use-current-user';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { FINISHED_SESSIONS_START } from '@product/game-session-app-module-shared/finished-sessions-query';
import { finishedSessions } from '@product/game-session-app-module-shared/tables';
import { PersonalGames } from '@product/game-session-client/personal-games';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { openConformanceDb } from '@product/permissions-shared/world';
import {
  type QuickPlayGame,
  QuickPlayGamesContext,
} from '@product/quick-play-client/quick-play-games';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { readingFrom } from './history-sql';

afterEach(cleanup);

function availableGames(): readonly QuickPlayGame[] {
  const base = { alsoCalled: '', goal: '' };
  return [
    {
      ...base,
      id: 'board',
      name: 'Board',
      kinds: ['person'],
      variants: [{ ...base, id: 'trio', name: 'Trio', kinds: ['person'] }],
    },
    { ...base, id: 'cards', name: 'Cards', kinds: ['person'] },
    { ...base, id: 'solo', name: 'Solo', kinds: ['puzzle'] },
  ];
}

async function emptyArchive() {
  const { clock, timers } = createHarnessClock();
  const db = await openConformanceDb([...MULTIPLAYER_TABLES, finishedSessions]);
  onTestFinished(() => db.disconnect());
  const { engine, settled } = readingFrom(db);
  const who = spyOn(user, 'useMyId').mockReturnValue(() => 'alice');
  onTestFinished(() => who.mockRestore());
  const subscriptions = spyOn(engine, 'subscribeQueries');
  const [online, connect] = createSignal(true);
  const status = engine.status.getSnapshot();
  spyOn(engine.status, 'getSnapshot').mockImplementation(() => ({
    ...status,
    online: online(),
  }));
  const viewport = { width: 320, height: 844 };
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <SyncEngineProvider value={engine}>
        <TaskContext scope="task" viewport={viewport} collection={viewport}>
          <ModerationProvider rules={shippedModerationRules()}>
            <QuickPlayGamesContext value={availableGames}>
              <PersonalGames
                catalog={{
                  standard: 'board',
                  opening: () => null,
                  variant: () => undefined,
                }}
                friends={new Set()}
                onBack={() => undefined}
              />
            </QuickPlayGamesContext>
          </ModerationProvider>
        </TaskContext>
      </SyncEngineProvider>
    </ClockProvider>
  ));
  expect(screen.queryByText('Choose a game')).toBeNull();
  await settled();
  expect(screen.getByText('No finished games on this device')).toBeVisible();
  return { clock, db, settled, subscriptions, connect };
}

const picker = { name: /Choose a game/ };

function chooseCards() {
  fireEvent.click(screen.getByRole('button', picker));
  flush();
  fireEvent.click(screen.getByRole('option', { name: 'Cards' }));
  flush();
}

test('the archive asks only for the first page of the selected multiplayer game', async () => {
  const { subscriptions, clock } = await emptyArchive();
  fireEvent.click(screen.getByRole('button', picker));
  flush();
  expect(screen.queryByText('Solo')).toBeNull();
  expect(screen.getByRole('option', { name: 'Trio' })).toBeVisible();
  expect(subscriptions).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('option', { name: 'Cards' }));
  flush();
  expect(subscriptions).toHaveBeenCalledTimes(1);
  expect(subscriptions).toHaveBeenCalledWith([
    {
      name: 'finishedGameSessions',
      params: { gameId: 'cards', ...FINISHED_SESSIONS_START },
    },
  ]);
  await Promise.resolve();
  flush();
  expect(screen.getByText(/No recent Cards games/)).toBeVisible();
  const stalled = Promise.withResolvers<boolean>();
  subscriptions.mockReturnValueOnce({
    ready: stalled.promise,
    unsubscribe: () => stalled.resolve(false),
  });
  chooseCards();
  clock.advance(15_000);
  await Promise.resolve();
  flush();
  expect(screen.getByText(/Couldn’t load Cards games/)).toBeVisible();
  expect(screen.getByRole('button', picker)).toBeEnabled();
});

test('the archive releases a failed request and does not restart it on reconnect', async () => {
  const { subscriptions, connect } = await emptyArchive();
  const unsubscribe = mock(() => undefined);
  const pending = Promise.withResolvers<boolean>();
  subscriptions.mockReturnValueOnce({ ready: pending.promise, unsubscribe });
  chooseCards();
  expect(screen.getByText(/Looking for Cards/)).toBeVisible();
  expect(screen.getByRole('button', picker)).toBeDisabled();
  pending.reject(new Error('unavailable'));
  await Promise.resolve();
  flush();
  expect(screen.getByText(/Couldn’t load Cards games/)).toBeVisible();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  const late = Promise.withResolvers<boolean>();
  subscriptions.mockReturnValueOnce({ ready: late.promise, unsubscribe });
  chooseCards();
  connect(false);
  flush();
  expect(unsubscribe).toHaveBeenCalledTimes(2);
  expect(screen.getByText(/You’re offline/)).toBeVisible();
  expect(screen.queryByRole('button', picker)).toBeNull();
  connect(true);
  late.resolve(true);
  await Promise.resolve();
  flush();
  expect(subscriptions).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('button', picker)).toBeEnabled();
  expect(screen.queryByText(/No recent Cards games/)).toBeNull();
});

test('arriving records replace the picker even before its request settles', async () => {
  const { db, subscriptions, settled } = await emptyArchive();
  const late = Promise.withResolvers<boolean>();
  const unsubscribe = mock(() => undefined);
  subscriptions.mockReturnValueOnce({ ready: late.promise, unsubscribe });
  chooseCards();
  await db.run(sql`INSERT INTO game_finished_sessions
    (id,game_id,white_id,black_id,outcome,ended_at)
    VALUES ('one','cards','alice','bob','black','2026-04-21T11:00:00Z')`);
  await settled();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  late.resolve(true);
  await Promise.resolve();
  flush();
  expect(screen.getByText(/Cards ·/)).toBeVisible();
  expect(screen.queryByText(/No recent Cards games/)).toBeNull();
  expect(screen.queryByRole('button', picker)).toBeNull();
});
