import { afterEach, expect, spyOn, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import * as user from '@product/auth-client/use-current-user';
import {
  ImportedHistory,
  PersonalGames,
} from '@product/game-session-client/personal-games';
import { PersonalGamesView } from '@product/game-session-client/personal-games-view';
import {
  createPersonalIndex,
  type PersonalGame,
} from '@product/game-session-client/personal-history';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

import { readingFrom } from './history-sql';
import { pendingSyncEngine } from './synced-clock-fixture';

afterEach(cleanup);
const supplied = {
  names: new Map([['outside:b', 'Bee']]),
  rows: [
    {
      id: 'import:1',
      people: ['outside:b'],
      at: 100,
      result: 'won',
      game: 'Board',
      imported: true,
      timedOut: false,
    },
  ],
} as const;

const win: PersonalGame = {
  id: 'one',
  people: ['b'],
  at: 100,
  result: 'won',
  game: 'Board',
  imported: false,
  timedOut: false,
};
const loss: PersonalGame = {
  ...win,
  id: 'two',
  game: 'Cards',
  result: 'lost',
  timedOut: true,
};

test('the open list updates and a friend filter stays active during local search', () => {
  const clock = createHarnessClock();
  const index = createPersonalIndex();
  const [history, update] = createSignal(index.replace([]));
  const viewport = { width: 390, height: 844 };
  renderWithI18n(() => (
    <ClockProvider clock={clock.clock} timers={clock.timers}>
      <TaskContext scope="content" viewport={viewport} collection={viewport}>
        <PersonalGamesView
          history={history()}
          friends={new Set(['b'])}
          names={
            new Map([
              ['b', 'Ben'],
              ['c', 'Carol'],
            ])
          }
          onBack={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
  expect(screen.getByText(/No finished games here yet/)).toBeVisible();
  expect(screen.queryByText(/Finished games on this device/)).toBeNull();
  update(index.replace([win]));
  flush();
  expect(screen.getByText(/Finished games on this device/)).toBeVisible();
  expect(screen.getAllByTestId('personal-result')).toHaveLength(1);
  update(index.replace([loss, win, { ...loss, id: 'other', people: ['c'] }]));
  flush();
  expect(screen.getAllByTestId('personal-result')).toHaveLength(3);
  expect(screen.getAllByTestId('personal-group')).toHaveLength(2);
  fireEvent.click(screen.getByText('Friends'));
  flush();
  expect(screen.getAllByTestId('personal-group')).toHaveLength(1);
  fireEvent.click(screen.getByText('Ben'));
  flush();
  expect(screen.getAllByTestId('personal-result')).toHaveLength(2);
  expect(screen.getByText('Board')).toBeDefined();
  expect(screen.getByText('Cards')).toBeDefined();
  update(index.replace([{ ...win, id: 'next' }, loss, win]));
  flush();
  expect(screen.getAllByTestId('personal-result')).toHaveLength(3);
  expect(screen.getAllByText('2 wins', { exact: false })).toHaveLength(2);
  fireEvent.input(screen.getByLabelText('Search my games'), {
    target: { value: 'timeout' },
  });
  flush();
  expect(screen.getAllByTestId('personal-result')).toHaveLength(1);
  expect(screen.getByText('Cards · Ben')).toBeDefined();
  expect(screen.queryByText('Cards · Carol')).toBeNull();
});

test('imported history is scoped to the owner and typing opens no subscriptions or SQL watches', async () => {
  const clock = createHarnessClock();
  const { engine, watches, settled } = readingFrom(pendingSyncEngine().db);
  const [owner, switchOwner] = createSignal('alice');
  const who = spyOn(user, 'useMyId').mockReturnValue(owner);
  const subscriptions = spyOn(engine, 'subscribeQueries');
  const viewport = { width: 390, height: 844 };
  try {
    renderWithI18n(() => (
      <ClockProvider clock={clock.clock} timers={clock.timers}>
        <SyncEngineProvider value={engine}>
          <TaskContext
            scope="content"
            viewport={viewport}
            collection={viewport}
          >
            <ImportedHistory
              value={(id) => (id === 'alice' ? supplied : undefined)}
            >
              <PersonalGames
                catalog={{
                  standard: 'board',
                  opening: () => null,
                  variant: () => undefined,
                }}
                friends={new Set()}
                onBack={() => undefined}
              />
            </ImportedHistory>
          </TaskContext>
        </SyncEngineProvider>
      </ClockProvider>
    ));
    await settled();
    expect(screen.getByText('Board · Bee')).toBeDefined();
    const search = screen.getByLabelText('Search my games');
    for (const term of ['loss', 'bee imported', 'won', 'bee']) {
      fireEvent.input(search, { target: { value: term } });
      flush();
      expect(screen.queryByText('Board · Bee') !== null).toBe(term !== 'loss');
    }
    expect(watches).toHaveLength(1);
    expect(subscriptions).not.toHaveBeenCalled();
    switchOwner('other');
    flush();
    await settled();
    expect(screen.queryByText('Board · Bee')).toBeNull();
  } finally {
    who.mockRestore();
    subscriptions.mockRestore();
  }
});
