import { afterEach, expect, mock, onTestFinished, spyOn, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import sql from '@platform/sql-shared/sql';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { TaskContext, TaskHistory } from '@platform/ui-semantic-client/testing';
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
  const [owner, switchOwner] = createSignal('alice');
  const who = spyOn(user, 'useMyId').mockReturnValue(owner);
  onTestFinished(() => who.mockRestore());
  const subscriptions = spyOn(engine, 'subscribeQueries');
  const [online, connect] = createSignal(true);
  const status = engine.status.getSnapshot();
  spyOn(engine.status, 'getSnapshot').mockImplementation(() => ({
    ...status,
    online: online(),
  }));
  const [width, resize] = createSignal(320);
  const viewport = {
    get width() {
      return width();
    },
    height: 844,
  };
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <SyncEngineProvider value={engine}>
        <TaskContext scope="task" viewport={viewport} collection={viewport}>
          <TaskHistory current={() => '/profile/games'}>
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
          </TaskHistory>
        </TaskContext>
      </SyncEngineProvider>
    </ClockProvider>
  ));
  expect(screen.queryByText('Choose a game')).toBeNull();
  await settled();
  expect(screen.getByText('No finished games on this device')).toBeVisible();
  return { clock, db, settled, subscriptions, connect, resize, switchOwner };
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
  expect(screen.getByRole('button', picker)).toHaveFocus();
  const stalled = Promise.withResolvers<boolean>();
  const unsubscribe = mock(() => stalled.resolve(false));
  subscriptions.mockReturnValueOnce({
    ready: stalled.promise,
    unsubscribe,
  });
  chooseCards();
  clock.advance(15_000);
  await Promise.resolve();
  flush();
  expect(screen.getByText(/Couldn’t load Cards games/)).toBeVisible();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', picker)).toBeEnabled();
  expect(screen.getByRole('button', picker)).toHaveFocus();
});

test('a failed start keeps the picker available after moving here from search', async () => {
  const { subscriptions } = await emptyArchive();
  subscriptions.mockImplementationOnce(() => {
    throw new Error('No connection');
  });
  screen.getByLabelText('Search my games').focus();
  chooseCards();
  await Promise.resolve();
  flush();
  const trigger = screen.getByRole('button', picker);
  expect(trigger).toHaveFocus();
  expect(trigger).toBeEnabled();
  expect(screen.getByRole('status')).toHaveTextContent(
    'Couldn’t load Cards games.'
  );
  chooseCards();
  await Promise.resolve();
  flush();
  expect(trigger).toHaveFocus();
  expect(screen.getByRole('status')).toHaveTextContent('No recent Cards games');
});

test('a layout change keeps the open picker and its one pending request, then returns to the same control', async () => {
  const { subscriptions, resize } = await emptyArchive();
  const pending = Promise.withResolvers<boolean>();
  const unsubscribe = mock(() => undefined);
  subscriptions.mockReturnValueOnce({ ready: pending.promise, unsubscribe });
  const trigger = screen.getByRole('button', picker);
  trigger.focus();
  fireEvent.click(trigger);
  flush();
  const option = screen.getByRole('option', { name: 'Trio' });
  option.focus();
  resize(1024);
  flush();
  expect(option).toHaveFocus();
  fireEvent.click(option);
  flush();
  resize(1023);
  flush();
  await Promise.resolve();
  expect(trigger).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('Looking for Trio');
  expect(screen.getByRole('button', { name: 'Stop loading' })).toHaveFocus();
  expect(subscriptions).toHaveBeenCalledTimes(1);
  expect(unsubscribe).not.toHaveBeenCalled();
  pending.resolve(true);
  await pending.promise;
  flush();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('status')).toHaveTextContent('No recent Trio games');
  expect(trigger).toHaveFocus();
  resize(1024);
  flush();
  await Promise.resolve();
  expect(trigger).toHaveFocus();
});

test('stopping a slow load frees the picker and a late failure cannot replace the next result', async () => {
  const { subscriptions, clock } = await emptyArchive();
  const pending = Promise.withResolvers<boolean>();
  const unsubscribe = mock(() => undefined);
  subscriptions.mockReturnValueOnce({ ready: pending.promise, unsubscribe });
  chooseCards();
  const stop = screen.getByRole('button', { name: 'Stop loading' });
  expect(stop).toHaveFocus();
  fireEvent.click(stop);
  flush();
  expect(screen.getByRole('button', picker)).toHaveFocus();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', picker));
  flush();
  fireEvent.click(screen.getByRole('option', { name: 'Board' }));
  await Promise.resolve();
  flush();
  pending.reject(new Error('earlier failure'));
  await Promise.resolve();
  clock.advance(15_000);
  flush();
  expect(screen.getByRole('status')).toHaveTextContent('No recent Board games');
  expect(screen.getByRole('button', picker)).toHaveFocus();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
});

test('a late response respects focus in search and a new owner never sees the previous request', async () => {
  const { subscriptions, settled, switchOwner } = await emptyArchive();
  const pending = Promise.withResolvers<boolean>();
  const unsubscribe = mock(() => undefined);
  subscriptions.mockReturnValueOnce({ ready: pending.promise, unsubscribe });
  chooseCards();
  const search = screen.getByLabelText('Search my games');
  search.focus();
  pending.resolve(false);
  await pending.promise;
  flush();
  expect(search).toHaveFocus();
  expect(screen.getByText(/Couldn’t load Cards games/)).toBeVisible();
  const late = Promise.withResolvers<boolean>();
  subscriptions.mockReturnValueOnce({ ready: late.promise, unsubscribe });
  chooseCards();
  switchOwner('');
  flush();
  expect(unsubscribe).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('button', picker)).toBeNull();
  switchOwner('bob');
  flush();
  await settled();
  const next = screen.getByLabelText('Search my games');
  next.focus();
  late.resolve(true);
  await late.promise;
  flush();
  expect(screen.queryByText(/Cards games/)).toBeNull();
  expect(next).toHaveFocus();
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
  expect(screen.getByRole('button', picker)).toHaveFocus();
  const late = Promise.withResolvers<boolean>();
  subscriptions.mockReturnValueOnce({ ready: late.promise, unsubscribe });
  chooseCards();
  connect(false);
  flush();
  expect(unsubscribe).toHaveBeenCalledTimes(2);
  expect(screen.getByText(/You’re offline/)).toBeVisible();
  expect(screen.queryByRole('button', picker)).toBeNull();
  await Promise.resolve();
  expect(screen.getByLabelText('Search my games')).toHaveFocus();
  connect(true);
  late.resolve(true);
  await Promise.resolve();
  flush();
  expect(subscriptions).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('button', picker)).toBeEnabled();
  expect(screen.queryByText(/No recent Cards games/)).toBeNull();
});

test('arriving records replace the pending picker, and logout clears their open comparison', async () => {
  const { db, subscriptions, settled, switchOwner } = await emptyArchive();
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
  expect(screen.getByTestId('personal-result')).toHaveFocus();
  fireEvent.click(screen.getByTestId('personal-compare'));
  flush();
  fireEvent.click(screen.getByTestId('personal-group'));
  flush();
  expect(screen.getByText('All comparisons')).toBeVisible();
  switchOwner('');
  flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText(/Cards ·/)).toBeNull();
  expect(screen.queryByLabelText('Search my games')).toBeNull();
  switchOwner('alice');
  flush();
  await settled();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByLabelText('Search my games')).toHaveValue('');
});
