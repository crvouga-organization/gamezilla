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
import { cleanup, fireEvent, screen, within } from '@solidjs/testing-library';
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
      <TaskContext scope="task" viewport={viewport} collection={viewport}>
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
  const carol = { ...loss, id: 'other', people: ['c'] };
  update(index.replace([loss, win, carol]));
  flush();
  expect(screen.getAllByTestId('personal-result')).toHaveLength(3);
  expect(screen.queryByTestId('personal-group')).toBeNull();
  expect(screen.queryByTestId('personal-by')).toBeNull();
  fireEvent.click(screen.getByTestId('personal-compare'));
  flush();
  expect(screen.getAllByTestId('personal-group')).toHaveLength(2);
  fireEvent.click(screen.getByText('Friends'));
  flush();
  expect(screen.getAllByTestId('personal-group')).toHaveLength(1);
  fireEvent.click(screen.getByText('Ben'));
  flush();
  expect(screen.getByText('Board')).toBeDefined();
  expect(screen.getByText('Cards')).toBeDefined();
  update(index.replace([{ ...win, id: 'next' }, loss, win, carol]));
  flush();
  expect(screen.getAllByText('2 wins', { exact: false })).toHaveLength(2);
  fireEvent.click(screen.getByTestId('personal-show-games'));
  flush();
  expect(screen.getAllByTestId('personal-result')).toHaveLength(3);
  expect(screen.queryByTestId('personal-by')).toBeNull();
  fireEvent.input(screen.getByLabelText('Search my games'), {
    target: { value: 'timeout' },
  });
  flush();
  expect(screen.getAllByTestId('personal-result')).toHaveLength(1);
  expect(screen.getByText('Cards · Ben')).toBeDefined();
  expect(screen.queryByText('Cards · Carol')).toBeNull();
  fireEvent.click(screen.getByTestId('personal-clear-group'));
  flush();
  expect(screen.getByText('Cards · Carol')).toBeVisible();
  expect(screen.getByLabelText('Search my games')).toHaveValue('timeout');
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
            scope="task"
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
    fireEvent.click(screen.getByTestId('personal-result'));
    flush();
    const result = within(screen.getByRole('dialog', { name: 'Game result' }));
    expect(result.getByText('Bee')).toBeVisible();
    expect(result.getByText('Imported')).toBeVisible();
    expect(watches).toHaveLength(1);
    expect(subscriptions).not.toHaveBeenCalled();
    switchOwner('other');
    flush();
    await settled();
    expect(screen.queryByText('Board · Bee')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByLabelText('Search my games')).toHaveValue('');
  } finally {
    who.mockRestore();
    subscriptions.mockRestore();
  }
});

for (const width of [320, 390, 1440]) {
  test(`the ${width}px archive reopens the chosen result without dropping the query, outcome or older games`, () => {
    const clock = createHarnessClock();
    const viewport = { width, height: 844 };
    const index = createPersonalIndex();
    const games = Array.from({ length: 14 }, (_, i) => ({
      ...win,
      id: String(i),
      opening: `Opening ${i}`,
    }));
    const [history, update] = createSignal(index.replace([loss, ...games]));
    renderWithI18n(() => (
      <ClockProvider clock={clock.clock} timers={clock.timers}>
        <TaskContext scope="task" viewport={viewport} collection={viewport}>
          <PersonalGamesView
            history={history()}
            friends={new Set(['b'])}
            names={new Map([['b', 'Ben']])}
            onBack={() => undefined}
          />
        </TaskContext>
      </ClockProvider>
    ));
    const search = screen.getByLabelText('Search my games');
    expect(screen.getByText('Latest games · 15')).toBeVisible();
    expect(screen.queryByTestId('personal-by')).toBeNull();
    expect(screen.getAllByTestId('personal-result')).toHaveLength(8);
    fireEvent.input(search, { target: { value: 'Ben' } });
    fireEvent.click(within(screen.getByTestId('personal-filter')).getByText('Won'));
    flush();
    expect(screen.getByText('14 matching games')).toBeVisible();
    fireEvent.click(screen.getByText('Show older games'));
    flush();
    const last = screen.getByText(/Opening 13/).closest('button');
    if (!last) throw new Error('The game must open from its row');
    last.focus();
    fireEvent.click(last);
    flush();
    const result = within(screen.getByRole('dialog', { name: 'Game result' }));
    expect(result.getByText('Opening 13')).toBeVisible();
    update(index.replace([{ ...win, id: 'new' }, loss, ...games]));
    flush();
    expect(result.getByText('Opening 13')).toBeVisible();
    fireEvent.click(result.getByTestId('personal-result-close'));
    flush();
    expect(search).toHaveValue('Ben');
    expect(screen.getAllByTestId('personal-result')).toHaveLength(15);
    expect(screen.queryByText('Cards · Ben')).toBeNull();
    expect(screen.getByText(/Opening 13/).closest('button')).toBe(last);
    fireEvent.click(screen.getByTestId('personal-compare'));
    flush();
    const compare = within(screen.getByRole('dialog', { name: 'Compare results' }));
    expect(compare.getByText('15 games')).toBeVisible();
    expect(compare.queryByText('Cards')).toBeNull();
    fireEvent.click(compare.getByTestId('personal-compare-close'));
    flush();
    expect(screen.getByLabelText('Search my games')).toHaveValue('Ben');
    expect(screen.getAllByTestId('personal-result')).toHaveLength(15);
    fireEvent.input(search, { target: { value: 'Carol' } });
    flush();
    expect(screen.getByText('0 matching games')).toBeVisible();
    fireEvent.click(screen.getByText('Show all games'));
    flush();
    expect(search).toHaveValue('');
    expect(screen.getByText('Cards · Ben')).toBeVisible();
  });
}
