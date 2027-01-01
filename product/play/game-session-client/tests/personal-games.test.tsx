import { afterEach, expect, spyOn, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { TaskContext, TaskHistory } from '@platform/ui-semantic-client/testing';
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

function mountArchive(games: readonly PersonalGame[], width = () => 390) {
  const clock = createHarnessClock();
  const index = createPersonalIndex();
  const [history, update] = createSignal(index.replace(games));
  const viewport = {
    get width() {
      return width();
    },
    height: 844,
  };
  renderWithI18n(() => (
    <ClockProvider clock={clock.clock} timers={clock.timers}>
      <TaskContext scope="task" viewport={viewport} collection={viewport}>
        <TaskHistory current={() => '/profile/games'}>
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
        </TaskHistory>
      </TaskContext>
    </ClockProvider>
  ));
  return (rows: readonly PersonalGame[]) => {
    update(index.replace(rows));
    flush();
  };
}

test('the open list updates and a friend filter stays active during local search', () => {
  const replace = mountArchive([]);
  expect(screen.getByText('No finished games on this device')).toBeVisible();
  expect(screen.queryByText(/Finished games on this device/)).toBeNull();
  replace([win]);
  expect(screen.getByText(/Finished games on this device/)).toBeVisible();
  expect(screen.getAllByTestId('personal-result')).toHaveLength(1);
  const carol = { ...loss, id: 'other', people: ['c'] };
  replace([loss, win, carol]);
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
  replace([{ ...win, id: 'next' }, loss, win, carol]);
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
          <TaskContext scope="task" viewport={viewport} collection={viewport}>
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

function archiveList(row: HTMLElement) {
  const list = row.closest<HTMLElement>(
    '[data-component="ScreenBodyScrollView"]'
  );
  if (!list) throw new Error('Expected a scrollable archive');
  return list;
}

function scrollToResult(row: HTMLElement) {
  const list = archiveList(row);
  list.scrollTop = 410;
  fireEvent.scroll(list);
}

test.each([
  ['Friends', /^Ben ·/, 1023, 1024],
  ['Rating', /^Board · blitz ·/, 1024, 1023],
] as const)(
  'the %s comparison, its keyboard return path and both scroll positions survive a layout change',
  (dimension, name, from, to) => {
    const [width, resize] = createSignal<number>(from);
    const games = Array.from({ length: 12 }, (_, i) => ({
      ...win,
      id: String(i),
      rating: { pool: 'Board · blitz', start: 1410 + i, delta: 1 },
    }));
    mountArchive([loss, ...games], width);
    const search = screen.getByLabelText('Search my games');
    fireEvent.input(search, { target: { value: 'Ben' } });
    fireEvent.click(
      within(screen.getByTestId('personal-filter')).getByText('Won')
    );
    fireEvent.click(screen.getByText('Show older games'));
    flush();
    const compare = screen.getByRole('button', { name: 'Compare' });
    scrollToResult(compare);
    compare.focus();
    fireEvent.click(compare);
    flush();
    const dialog = screen.getByRole('dialog', { name: 'Compare results' });
    const sheet = within(dialog);
    fireEvent.click(sheet.getByText(dimension));
    flush();
    const group = sheet.getByRole('button', { name });
    group.focus();
    fireEvent.click(group);
    flush();
    const back = sheet.getByRole('button', { name: 'All comparisons' });
    const scroll = back.closest<HTMLElement>('[data-component="ScrollView"]');
    if (!scroll) throw new Error('Expected a scrollable comparison');
    scroll.scrollTop = 68;
    for (const size of [to, from, to]) {
      resize(size);
      flush();
      expect(archiveList(compare).scrollTop).toBe(410);
      expect(dialog.isConnected).toBe(true);
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      expect(back).toHaveFocus();
      expect(scroll.scrollTop).toBe(68);
      expect(sheet.getByRole('heading', { name })).toBeVisible();
    }
    fireEvent.click(back);
    flush();
    expect(sheet.getByRole('button', { name })).toHaveFocus();
    resize(from);
    flush();
    expect(sheet.getByRole('button', { name })).toHaveFocus();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    flush();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(compare).toHaveFocus();
    expect(archiveList(compare).scrollTop).toBe(410);
    expect(screen.getByLabelText('Search my games')).toHaveValue('Ben');
    expect(screen.getAllByTestId('personal-result')).toHaveLength(12);
    fireEvent.click(compare);
    flush();
    expect(screen.getByRole('button', { name })).toBeVisible();
    expect(screen.queryByText('All comparisons')).toBeNull();
  }
);

for (const width of [320, 390, 1440]) {
  test(`the ${width}px archive reopens the chosen result without dropping the query, outcome or older games`, () => {
    const games = Array.from({ length: 14 }, (_, i) => ({
      ...win,
      id: String(i),
      opening: `Opening ${i}`,
    }));
    const [currentWidth, resize] = createSignal(width);
    const replace = mountArchive([loss, ...games], currentWidth);
    const search = screen.getByLabelText('Search my games');
    expect(screen.getByText('Latest games · 15')).toBeVisible();
    expect(screen.queryByTestId('personal-by')).toBeNull();
    expect(screen.getAllByTestId('personal-result')).toHaveLength(8);
    fireEvent.input(search, { target: { value: 'Ben' } });
    fireEvent.click(
      within(screen.getByTestId('personal-filter')).getByText('Won')
    );
    flush();
    expect(screen.getByText('14 matching games')).toBeVisible();
    fireEvent.click(screen.getByText('Show older games'));
    flush();
    const last = screen.getByText(/Opening 13/).closest('button');
    if (!last) throw new Error('The game must open from its row');
    scrollToResult(last);
    last.focus();
    fireEvent.click(last);
    flush();
    const result = within(screen.getByRole('dialog', { name: 'Game result' }));
    expect(result.getByText('Opening 13')).toBeVisible();
    resize(width >= 1024 ? 1023 : 1024);
    flush();
    expect(result.getByText('Opening 13')).toBeVisible();
    replace([{ ...win, id: 'new' }, loss, ...games]);
    expect(result.getByText('Opening 13')).toBeVisible();
    fireEvent.click(result.getByTestId('personal-result-close'));
    flush();
    expect(last).toHaveFocus();
    expect(archiveList(last).scrollTop).toBe(410);
    expect(search).toHaveValue('Ben');
    expect(screen.getAllByTestId('personal-result')).toHaveLength(15);
    expect(screen.queryByText('Cards · Ben')).toBeNull();
    expect(screen.getByText(/Opening 13/).closest('button')).toBe(last);
    fireEvent.click(screen.getByTestId('personal-compare'));
    flush();
    const compare = within(
      screen.getByRole('dialog', { name: 'Compare results' })
    );
    expect(compare.getByRole('heading', { name: '15 games' })).toBeVisible();
    expect(compare.queryByText('Cards')).toBeNull();
    fireEvent.click(compare.getByTestId('personal-compare-close'));
    flush();
    expect(archiveList(last).scrollTop).toBe(410);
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

test('the open comparison updates both its count and each group', () => {
  const replace = mountArchive([win]);
  fireEvent.click(screen.getByTestId('personal-compare'));
  flush();
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getAllByText(/1 win/)).toHaveLength(2);
  replace([win, { ...win, id: 'second' }, loss]);
  expect(dialog.getByRole('heading', { name: '3 games' })).toBeVisible();
  expect(dialog.getAllByText(/2 wins/)).toHaveLength(2);
  expect(dialog.getAllByTestId('personal-group')).toHaveLength(2);
  replace([loss]);
  expect(dialog.queryByText('Board')).toBeNull();
  expect(dialog.getAllByText('0 wins · 0 draws · 1 loss')).toHaveLength(2);
});

test('time losses and imports describe the outcomes already counted', () => {
  mountArchive([
    win,
    { ...loss, game: win.game, imported: true },
    { ...win, id: 'draw', result: 'draw' },
    { ...win, id: 'unscored', result: 'unscored', imported: true },
  ]);
  fireEvent.click(screen.getByTestId('personal-compare'));
  flush();
  const sheet = within(screen.getByRole('dialog'));
  const outcomes = '1 win · 1 draw · 1 loss · 1 unscored';
  const details = 'Includes 1 loss on time. 2 games imported.';
  expect(sheet.getByRole('heading', { name: '4 games' })).toBeVisible();
  expect(sheet.getAllByText(outcomes)).toHaveLength(2);
  expect(sheet.getAllByText(details)).toHaveLength(2);
  fireEvent.click(sheet.getByText('Friends'));
  flush();
  fireEvent.click(
    sheet.getByRole('button', { name: `Ben · 4 games ${outcomes} ${details}` })
  );
  flush();
  expect(sheet.getAllByText(outcomes)).toHaveLength(2);
  expect(sheet.getAllByText(details)).toHaveLength(2);
});

test('the chart compares only matching starts, even across gaps and imports', () => {
  const pool = 'Board · rapid';
  const rated = (day: number, start: number, delta: number) => ({
    ...win,
    id: String(day),
    at: new Date(2026, 3, day, 12).getTime(),
    rating: { pool, start, delta },
  });
  mountArchive([
    { ...rated(24, 1900, 6), people: ['c'] },
    rated(22, 1480, 7),
    { ...rated(8, 1410, 10), imported: true },
    { ...loss, at: new Date(2026, 3, 10, 12).getTime() },
    rated(12, 1500, 12),
    { ...win, id: 'other', rating: { pool: 'Other', start: 1234, delta: 5 } },
  ]);
  fireEvent.input(screen.getByLabelText('Search my games'), {
    target: { value: 'Ben' },
  });
  fireEvent.click(screen.getByTestId('personal-compare'));
  flush();
  fireEvent.click(screen.getByText('Rating'));
  flush();
  fireEvent.click(screen.getByText(pool));
  flush();
  const chart = within(screen.getByRole('dialog'));
  expect(chart.getByText('+70')).toBeVisible();
  expect(chart.getByText('Highest 1500')).toBeVisible();
  expect(chart.getByText('Lowest 1410')).toBeVisible();
  expect(chart.getByText(/Starting ratings from 1410 to 1480/)).toBeVisible();
  expect(chart.getByText(/Apr 8.*22, 2026/)).toBeVisible();
  expect(chart.queryByText(/Net change/)).toBeNull();
});

test('a group past the first page keeps keyboard focus through the breakdown and back', () => {
  const games = Array.from({ length: 10 }, (_, i) => ({
    ...win,
    id: String(i),
    game: `Game ${i}`,
  }));
  const replace = mountArchive(games);
  fireEvent.click(screen.getByTestId('personal-compare'));
  flush();
  fireEvent.click(screen.getByText('Show more results'));
  flush();
  const sheet = within(screen.getByRole('dialog'));
  const origin = sheet.getByRole('button', { name: /^Game 9 / });
  origin.focus();
  fireEvent.click(origin);
  flush();
  const back = sheet.getByRole('button', { name: 'All comparisons' });
  expect(back).toHaveFocus();
  replace([...games, { ...win, game: 'Game 9' }]);
  expect(
    sheet.getByRole('heading', { name: 'Game 9 · 2 games' })
  ).toBeVisible();
  expect(back).toHaveFocus();
  fireEvent.click(back);
  flush();
  expect(sheet.getByRole('button', { name: /^Game 9 / })).toHaveFocus();
  expect(sheet.getAllByTestId('personal-group')).toHaveLength(10);
});

test('a rating comparison stays in its own sheet and Escape returns to the current search', () => {
  const rating = { pool: 'Board · blitz', start: 1430, delta: -8 };
  mountArchive([{ ...win, rating }, loss]);
  const search = screen.getByLabelText('Search my games');
  fireEvent.input(search, { target: { value: 'Ben' } });
  const compare = screen.getByRole('button', { name: 'Compare' });
  compare.focus();
  fireEvent.click(compare);
  flush();
  fireEvent.click(screen.getByText('Rating'));
  flush();
  const group = screen.getByRole('button', { name: /^Board · blitz / });
  group.focus();
  fireEvent.click(group);
  flush();
  const back = screen.getByRole('button', { name: 'All comparisons' });
  expect(back).toHaveFocus();
  expect(
    screen.getByText(/Rating change for this game was -8\./)
  ).toBeVisible();
  expect(screen.queryByText(/Starting ratings from/)).toBeNull();
  fireEvent.click(back);
  flush();
  expect(screen.getByRole('button', { name: /^Board · blitz / })).toHaveFocus();
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(compare).toHaveFocus();
  expect(search).toHaveValue('Ben');
  expect(screen.getAllByTestId('personal-result')).toHaveLength(2);
  fireEvent.click(compare);
  flush();
  expect(screen.getByText('Board · blitz')).toBeVisible();
});

test('an erased result cannot turn into its neighbour while open', () => {
  const replace = mountArchive([win, loss]);
  fireEvent.click(screen.getByText('Board · Ben'));
  flush();
  const result = screen.getByRole('dialog', { name: 'Game result' });
  expect(within(result).getByText('Board')).toBeVisible();
  replace([loss]);
  expect(within(result).getByText(/no longer available/)).toBeVisible();
  expect(within(result).queryByText('Board')).toBeNull();
  expect(within(result).queryByText('Cards')).toBeNull();
  fireEvent.keyDown(result, { key: 'Escape' });
  flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText('Cards · Ben')).toBeVisible();
});

test('the imported filter and the search can be combined independently', () => {
  mountArchive([win, { ...loss, imported: true, opening: 'Italian Game' }]);
  const search = screen.getByLabelText('Search my games');
  const filters = within(screen.getByTestId('personal-filter'));
  fireEvent.click(filters.getByText('Imported'));
  fireEvent.input(search, { target: { value: 'Ben' } });
  flush();
  expect(screen.getByText('1 matching game')).toBeVisible();
  expect(screen.getByText('Cards · Ben')).toBeVisible();
  expect(screen.queryByText('Board · Ben')).toBeNull();
  fireEvent.input(search, { target: { value: 'Italian Ben' } });
  flush();
  fireEvent.click(screen.getByTestId('personal-result'));
  flush();
  expect(
    within(screen.getByRole('dialog')).getByText('Italian Game')
  ).toBeVisible();
  fireEvent.click(screen.getByTestId('personal-result-close'));
  flush();
  expect(search).toHaveValue('Italian Ben');
  fireEvent.input(search, { target: { value: 'Ben' } });
  flush();
  expect(screen.queryByText('Board · Ben')).toBeNull();
  fireEvent.click(filters.getByText('All'));
  flush();
  expect(screen.getByText('2 matching games')).toBeVisible();
});
