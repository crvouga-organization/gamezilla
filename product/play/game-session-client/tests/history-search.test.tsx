import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import type { SavedGames } from '@product/game-session-client/archive-controls';
import {
  createHistoryControls,
  type GameHistoryRow,
  GameHistoryScreenView,
} from '@product/game-session-client/game-history-screen-view';
import {
  historyMoveIndex,
  historyNotation,
} from '@product/game-session-client/history-notation';
import { newestFirst } from '@product/game-session-client/use-game-records';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

test('denied history needs no browser controls and shows no games', () => {
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 375, height: 760 }}>
      <GameHistoryScreenView
        denial={{
          subject: 'permission',
          title: 'Join this space to see its games',
          dataSet: { testid: 'game-history-denial' },
        }}
        loading={false}
        records={[]}
        statistics={{ wins: 0, losses: 0, draws: 0 }}
        onSelect={() => undefined}
      />
    </TaskContext>
  ));
  expect(screen.getByTestId('game-history-denial')).toHaveTextContent(
    'Join this space to see its games'
  );
  expect(screen.queryByTestId('game-history-empty')).toBeNull();
});

test('multiword actions match only across complete move boundaries', () => {
  const find = historyNotation(['WONTS f8 36', 'Pass', 'Pass', 'Pass']);
  expect(find('wonts f8 36 pass')).toBe(2);
  expect(find('pass pass')).toBe(3);
  expect(find('36 pass')).toBeUndefined();
});

test('merged history honors time zones and keeps undated games last', () => {
  const times = [
    null,
    '2026-02-09T22:00:00Z',
    '2026-02-10T00:30:00+04:00',
    '2026-02-10T00:00:00Z',
  ];
  expect(
    newestFirst(times.map((endedAt, id) => ({ endedAt, id }))).map(
      (row) => row.id
    )
  ).toEqual([3, 1, 2, 0]);
});

test('large history reads each timestamp once and preserves equal and invalid time order', () => {
  let reads = 0;
  const dates = [
    'invalid',
    '2026-02-10T12:00:00Z',
    '2026-02-10T13:00:00+01:00',
    null,
  ];
  const records = Array.from({ length: 500 }, (_, id) => ({
    id,
    get endedAt() {
      reads++;
      return dates[id % dates.length] ?? null;
    },
  }));
  const first = records[1];
  const ordered = newestFirst(records);
  expect(reads).toBe(500);
  expect(ordered[0]).toBe(first);
  expect(ordered.slice(0, 4).map((row) => row.id)).toEqual([1, 2, 5, 6]);
  expect(ordered.slice(250, 254).map((row) => row.id)).toEqual([0, 3, 4, 7]);
});

function historyRows(numbered: boolean, extraOpponent: boolean) {
  const records: GameHistoryRow[] = (
    ['won', 'lost', 'draw', 'cancelled', null, 'won'] as const
  ).map((outcome, id) => ({
    id: String(id),
    numbered,
    outcome,
    endedAt: id === 1 ? new Date(2026, 1, 12, 13).toISOString() : null,
    variant: id === 1 ? 'Pop Out' : undefined,
    ratingChange: id === 0 ? 7 : undefined,
    label: id === 1 ? 'By resignation' : '',
    clock: id === 0 ? '5+0' : '15+0',
    notation: id === 1 ? ['e4', 'e5', 'Nf3', 'Nc6'] : ['d4'],
    players: [
      {
        person: id === 5 ? 'other' : 'id',
        plainName: '',
        rating: id === 0 || id === 4 ? '1623?' : '1422',
        local: false,
        bot: false,
      },
    ],
  }));
  if (extraOpponent && records[0]) {
    records[0] = {
      ...records[0],
      players: [
        ...records[0].players,
        {
          person: 'kai',
          plainName: 'Kai',
          rating: '1300',
          local: false,
          bot: false,
        },
      ],
    };
  }
  return records;
}

function mountHistory(
  width: number,
  bookmarks?: SavedGames,
  numbered = false,
  extraOpponent = false
) {
  const clock = createHarnessClock();
  const opened: string[] = [];
  const records = historyRows(numbered, extraOpponent);
  const controls = createHistoryControls();
  renderWithI18n(() => (
    <ClockProvider clock={clock.clock} timers={clock.timers}>
      <TaskContext scope="workspace" viewport={{ width, height: 760 }}>
        <GameHistoryScreenView
          controls={controls}
          bookmarks={bookmarks}
          loading={false}
          records={records}
          statistics={{ wins: 2, losses: 1, draws: 1 }}
          names={new Map([['id', 'Jordan_e5']])}
          onSelect={(id, ply) => opened.push(ply ? id + '@' + ply : id)}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const search = (value: string) => {
    fireEvent.input(screen.getByLabelText('Search game history'), {
      target: { value },
    });
    flush();
  };
  return { opened, search, back: controls.back };
}

for (const width of [375, 1280])
  test('find a game, narrow by result and open replay at ' + width, () => {
    const { opened, search } = mountHistory(width);
    search('@jOrDaN');
    expect(screen.getAllByTestId('game-history-record')).toHaveLength(5);
    expect(
      screen.getByTestId('game-history-statistics').getAttribute('data-wins')
    ).toBe('1');
    search('@e5');
    fireEvent.click(
      screen.getAllByTestId('game-history-record').at(1) ??
        screen.getByTestId('game-history-record')
    );
    expect(opened.pop()).toBe('1');
    search('e5');
    fireEvent.click(
      screen.getAllByTestId('game-history-record').at(1) ??
        screen.getByTestId('game-history-record')
    );
    expect(opened.pop()).toBe('1@2');
    search('1600+');
    expect(screen.getAllByTestId('game-history-record')).toHaveLength(1);
    expect(screen.getByTestId('game-history-record').textContent).toContain(
      'Rating +7'
    );
    search('1422-');
    expect(screen.getAllByTestId('game-history-record')).toHaveLength(4);
    search('5+0');
    expect(screen.getAllByTestId('game-history-record')).toHaveLength(1);
    expect(
      screen.getByTestId('game-history-statistics').getAttribute('data-losses')
    ).toBe('0');
    search('e5   nf3');
    expect(screen.getAllByTestId('game-history-record')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('game-history-record'));
    expect(opened.pop()).toBe('1@3');
    search('f3');
    expect(screen.queryAllByTestId('game-history-record')).toHaveLength(0);
    search('unknown');
    expect(screen.getByText('No matching games')).toBeTruthy();
    search('resign');
    fireEvent.click(screen.getByRole('radio', { name: /^Lost/ }));
    flush();
    fireEvent.click(screen.getByTestId('game-history-record'));
    expect(opened).toEqual(['1']);
    search('');
    expect(screen.getAllByTestId('game-history-record')).toHaveLength(1);
  });

for (const width of [375, 1280])
  test(
    'explore personal moves and jump to the reached replay position at ' +
      width,
    () => {
      const { opened, search, back } = mountHistory(width);
      const click = (label: string) => {
        fireEvent.click(
          screen.queryByRole('button', { name: label }) ??
            screen.getByText(label)
        );
        flush();
      };
      click('History menu');
      click('Explore moves');
      expect(screen.getAllByTestId('game-history-record')).toHaveLength(4);
      click('My games');
      expect(screen.getAllByTestId('history-continuation')).toHaveLength(2);
      click('e4');
      click('e5');
      fireEvent.click(screen.getByTestId('game-history-record'));
      flush();
      expect(opened).toEqual(['1@2']);
      click('Previous move');
      click('First move');
      search('resignation');
      expect(screen.queryByText('d4')).toBeNull();
      back()?.();
      flush();
      expect(screen.getAllByTestId('game-history-record')).toHaveLength(1);
    }
  );

for (const width of [320, 1280])
  test(
    'compare results, filter by opponents and review a game at ' + width,
    () => {
      const { opened, search, back } = mountHistory(width);
      const click = (label: string) => {
        fireEvent.click(
          screen.queryByRole('button', { name: label }) ??
            screen.getByText(label)
        );
        flush();
      };
      click('History menu');
      click('Compare results');
      expect(screen.getByTestId('performance-group').textContent).toContain(
        '4 games'
      );
      click('Players');
      expect(screen.getAllByTestId('performance-group')).toHaveLength(2);
      click('Jordan_e5');
      expect(screen.getAllByTestId('game-history-record')).toHaveLength(3);
      search('Nf3');
      expect(screen.getAllByTestId('game-history-record')).toHaveLength(1);
      search('');
      click('Format');
      click('Pop Out');
      expect(screen.getAllByTestId('game-history-record')).toHaveLength(1);
      click('Clock');
      expect(screen.getAllByTestId('performance-group')).toHaveLength(2);
      click('15+0');
      expect(screen.getAllByTestId('game-history-record')).toHaveLength(3);
      search('Nf3');
      fireEvent.click(screen.getByTestId('game-history-record'));
      expect(opened).toEqual(['1@3']);
      search('');
      back()?.();
      flush();
      click('Opponent');
      expect(screen.getAllByTestId('performance-group')).toHaveLength(2);
      click('Provisional rating');
      expect(screen.getByTestId('game-history-record').textContent).toContain(
        'Rating +7'
      );
      click('Ending');
      click('By resignation');
      expect(screen.getByTestId('game-history-record').textContent).toContain(
        'Lost'
      );
      back()?.();
      flush();
      back()?.();
      flush();
      expect(screen.getAllByTestId('game-history-record')).toHaveLength(6);
    }
  );

test('local date search combines with opponents, ratings and replay moves', () => {
  const { opened, search } = mountHistory(375);
  for (const query of [
    '2026-02',
    '2026-02-12 @Jordan',
    '2026-02 pop out',
    '2026-01..2026-02 @Jordan',
    '2026-02-12..2026-02-12',
    '2026-02-12..2026-03 e4',
    '2026-02 1422-',
    '2026-02-12 e4 e5',
  ]) {
    search(query);
    expect(screen.getAllByTestId('game-history-record')).toHaveLength(1);
  }
  fireEvent.click(screen.getByTestId('game-history-record'));
  expect(opened).toEqual(['1@2']);
  for (const value of [
    '2026-02-13..2026-01',
    '2026-01..2026-02-11',
    '2026-02..2026-02-31',
    '2026-01..2026-01',
  ]) {
    search(value);
    expect(screen.queryAllByTestId('game-history-record')).toHaveLength(0);
  }
  search('2026-02-13');
  expect(screen.getByText('No matching games')).toBeTruthy();
  search('2026-02-31');
  expect(screen.queryAllByTestId('game-history-record')).toHaveLength(0);
  search('');
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(6);
});

test('move searches reuse their index until a game gets a new move list', () => {
  const index = historyMoveIndex();
  const moves = ['e4', 'c5'];
  expect(index(moves)).toBe(index(moves));
  expect(index([...moves, 'Nf3'])?.('nf3')).toBe(3);
  expect(index(moves)?.('nf3')).toBeUndefined();
});

test('opponent groups and an open band track filtered personal games through search changes', () => {
  const { opened, search, back } = mountHistory(320);
  const click = (label: string) => {
    fireEvent.click(
      screen.queryByRole('button', { name: label }) ?? screen.getByText(label)
    );
    flush();
  };
  search('@jordan');
  click('History menu');
  click('Compare results');
  click('Opponent');
  expect(screen.getAllByTestId('performance-group')).toHaveLength(2);
  click('1400–1599');
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(2);
  search('1600+');
  expect(screen.queryAllByTestId('game-history-record')).toHaveLength(0);
  search('Nf3');
  fireEvent.click(screen.getByTestId('game-history-record'));
  expect(opened).toEqual(['1@3']);
  search('1422-');
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(3);
  back()?.();
  flush();
  expect(screen.getByTestId('performance-group').textContent).toContain(
    '3 games'
  );
});

test('retrying a failed bookmark read leaves the search intact until the player opens saved games', () => {
  const [failed, setFailed] = createSignal(true);
  const [active, setActive] = createSignal(false);
  const { search } = mountHistory(320, {
    ready: () => true,
    failed: () => false,
    loadFailed: failed,
    retry: () => setFailed(false),
    active,
    toggle: () => setActive((v) => !v),
  });
  search('1600+');
  fireEvent.click(screen.getByText('Retry loading saved games'));
  flush();
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(1);
  expect(active()).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Saved games' }));
  flush();
  expect(active()).toBe(true);
  expect(screen.getByRole('button', { name: 'Saved games' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
});

test('show chess-specific search help and open the last ply of a dated PGN fragment', () => {
  const { opened, search } = mountHistory(320, undefined, true);
  search('2026-02 1... e5! {best} (1... c5) 2.Nf3 $1');
  fireEvent.click(screen.getByTestId('history-search-tips'));
  flush();
  expect(screen.getByText(/Include move numbers/).textContent).toContain(
    '1... e5'
  );
  fireEvent.keyDown(document, { key: 'Escape' });
  flush();
  expect(screen.queryByText(/Include move numbers/)).toBeNull();
  fireEvent.click(screen.getByTestId('game-history-record'));
  expect(opened).toEqual(['1@3']);
});
test('other game archives explain move search without offering chess notation', () => {
  mountHistory(320);
  fireEvent.click(screen.getByTestId('history-search-tips'));
  flush();
  expect(screen.getByText(/Enter consecutive moves/)).toBeTruthy();
  expect(screen.queryByText(/Include move numbers/)).toBeNull();
});

test('filter opponent ratings by range with a date and a numbered move on a phone', () => {
  const { opened, search } = mountHistory(320, undefined, true);
  search('1422..1623');
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(5);
  search('1623..1422');
  expect(screen.queryAllByTestId('game-history-record')).toHaveLength(0);
  search('1600+ @jordan');
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(1);
  search('1422- @Jordan');
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(3);
  search('1623..1700 5+0');
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(1);
  search('2026-02 1400..1421 1...e5');
  expect(screen.queryAllByTestId('game-history-record')).toHaveLength(0);
  search('2026-02 1400..1500 1...e5 2.Nf3!');
  fireEvent.click(screen.getByTestId('game-history-record'));
  expect(opened).toEqual(['1@3']);
});

test('a multiplayer name and rating must belong to the same opponent', () => {
  const { search } = mountHistory(1280, undefined, false, true);
  for (const query of ['1300..1400 @Kai', '1300- kai', '1623+ @Jordan']) {
    search(query);
    expect(screen.getAllByTestId('game-history-record')).toHaveLength(1);
  }
  for (const query of ['1500+ @Kai', '1500+ kai', '1300- @Jordan']) {
    search(query);
    expect(screen.queryAllByTestId('game-history-record')).toHaveLength(0);
  }
});

test('history mounts a phone window and searches every loaded game', () => {
  const clock = createHarnessClock();
  const controls = createHistoryControls();
  const opened: [string, number | undefined][] = [];
  const records = Array.from(
    { length: 500 },
    (_, index): GameHistoryRow => ({
      id: String(index),
      outcome: 'won',
      players: [],
      endedAt: null,
      label: 'Victory',
      notation: index === 499 ? ['e4', 'Nf6'] : ['d4'],
    })
  );
  const phone = { width: 390, height: 720 };
  renderWithI18n(() => (
    <ClockProvider clock={clock.clock} timers={clock.timers}>
      <TaskContext scope="content" viewport={phone} collection={phone}>
        <GameHistoryScreenView
          controls={controls}
          loading={false}
          records={records}
          statistics={{ wins: records.length, losses: 0, draws: 0 }}
          onSelect={(id, ply) => opened.push([id, ply])}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const mounted = screen.getAllByTestId('game-history-record');
  expect(mounted.length).toBeLessThan(20);
  fireEvent.input(screen.getByLabelText('Search game history'), {
    target: { value: 'Nf6' },
  });
  flush();
  fireEvent.click(screen.getByTestId('game-history-record'));
  expect(opened).toEqual([['499', 2]]);
});

test('the search box is in place before the games are and leaves only when there are none', () => {
  const clock = createHarnessClock();
  const controls = createHistoryControls();
  const [loading, setLoading] = createSignal(true);
  const [records, setRecords] = createSignal<GameHistoryRow[]>([]);
  renderWithI18n(() => (
    <ClockProvider clock={clock.clock} timers={clock.timers}>
      <TaskContext scope="workspace" viewport={{ width: 390, height: 760 }}>
        <GameHistoryScreenView
          controls={controls}
          loading={loading()}
          records={records()}
          statistics={{ wins: 0, losses: 0, draws: 0 }}
          onSelect={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const box = screen.getByLabelText('Search game history');
  const tips = screen.getByTestId('history-search-tips');
  setRecords(historyRows(false, false));
  setLoading(false);
  flush();
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(6);
  expect(screen.getByLabelText('Search game history')).toBe(box);
  expect(screen.getByTestId('history-search-tips')).toBe(tips);
  expect(box).toHaveAttribute('placeholder', 'Player or moves');

  setRecords(
    historyRows(false, false).map((row) => ({ ...row, notation: [] }))
  );
  flush();
  expect(box).toHaveAttribute('placeholder', 'Player or date');
  fireEvent.click(tips);
  flush();
  expect(screen.getByText(/Add @name after the rating/)).toBeTruthy();
  expect(screen.queryByText(/move sequence|consecutive moves/)).toBeNull();
  fireEvent.keyDown(document, { key: 'Escape' });
  flush();

  setRecords([]);
  flush();
  expect(screen.getByTestId('game-history-empty')).toBeInTheDocument();
  expect(screen.queryByLabelText('Search game history')).toBeNull();
});
