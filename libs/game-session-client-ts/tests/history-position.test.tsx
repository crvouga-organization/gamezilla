import { afterEach, expect, test } from 'bun:test';
import {
  type GameHistoryRow,
  GameHistoryScreenView,
} from '@libs/game-session-client-ts/game-history-screen-view';
import { historyPositionIndex } from '@libs/game-session-client-ts/history-explorer';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

function row(
  id: string,
  notation: string[],
  outcome: GameHistoryRow['outcome'],
  key: string
): GameHistoryRow {
  return {
    id,
    notation,
    outcome,
    side: 'White',
    players: [],
    label: '',
    endedAt: null,
    positionKey: (ply) => (ply === 3 ? key : undefined),
  };
}

function mount(width: number, extra: readonly GameHistoryRow[] = []) {
  const clock = createHarnessClock();
  const opened: string[] = [];
  const alternative = ['g3', 'd5', 'Nf3', 'c5'];
  const records = [
    ...extra,
    row('original', ['Nf3', 'd5', 'g3', 'Nf6'], 'won', 'shared'),
    row('other order', alternative, 'lost', 'shared'),
    { ...row('another side', alternative, 'won', 'shared'), side: 'Black' },
    row('unrelated', ['g3', 'e5', 'Nf3', 'h5'], 'draw', 'different'),
    row('watched', alternative, null, 'shared'),
    row('aborted', alternative, 'cancelled', 'shared'),
    row('ended', alternative.slice(0, 3), 'draw', 'shared'),
  ];
  renderWithI18n(() => (
    <ClockProvider clock={clock.clock} timers={clock.timers}>
      <TaskContext scope="content" viewport={{ width, height: 700 }}>
        <GameHistoryScreenView
          records={records}
          statistics={{ wins: 2, losses: 1, draws: 2 }}
          loading={false}
          onSelect={(id, ply) => opened.push(id + '@' + ply)}
        />
      </TaskContext>
    </ClockProvider>
  ));
  return opened;
}

function choose(...labels: string[]) {
  for (const label of labels) {
    fireEvent.click(screen.getByText(label));
    flush();
  }
}
for (const width of [320, 1280])
  test(
    'compare other move orders, choose a reply and return to the original games at ' +
      width,
    () => {
      const opened = mount(width);
      choose('Explore moves', 'White', 'Nf3', 'd5', 'g3');
      expect(screen.getAllByTestId('game-history-record')).toHaveLength(1);
      choose('Include other move orders');
      expect(screen.getAllByTestId('game-history-record')).toHaveLength(3);
      expect(screen.getAllByTestId('history-continuation')).toHaveLength(2);
      choose('c5');
      fireEvent.click(screen.getByTestId('game-history-record'));
      expect(opened).toEqual(['other order@4']);
      choose('Back one step', 'Exact move order');
      expect(screen.queryByText('c5')).toBeNull();
      fireEvent.click(screen.getByTestId('game-history-record'));
      expect(opened).toEqual(['other order@4', 'original@3']);
    }
  );

test('position reads are lazy and cached and never infer a match from missing or unreadable boards', () => {
  let reads = 0;
  const key = (position: string) => {
    reads++;
    if (position === 'bad') throw new Error('invalid position');
    return position;
  };
  const moves = [{ after: 'board' }, { after: 'bad' }];
  expect(historyPositionIndex(undefined, moves)).toBeUndefined();
  const index = historyPositionIndex(key, moves);
  expect(reads).toBe(0);
  expect(index?.(1)).toBe('board');
  expect(index?.(1)).toBe('board');
  expect(reads).toBe(1);
  expect(index?.(2)).toBeUndefined();
  expect(index?.(3)).toBeUndefined();
});

test('position comparisons survive search changes and exclude unreadable boards and other formats', () => {
  const moves = ['Nf3', 'd5', 'g3', 'Nf6'];
  const opened = mount(375, [
    {
      ...row('unreadable', moves, 'lost', 'shared'),
      positionKey: () => undefined,
    },
    { ...row('other format', moves, 'lost', 'shared'), variant: 'Alternate' },
  ]);
  const search = (value: string) => {
    fireEvent.input(screen.getByLabelText('Search game history'), {
      target: { value },
    });
    flush();
  };
  choose('Explore moves', 'White', 'Nf3', 'd5', 'g3');
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(2);
  choose('Include other move orders');
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(3);
  search('c5');
  expect(screen.getAllByTestId('history-continuation')).toHaveLength(1);
  fireEvent.click(screen.getByTestId('game-history-record'));
  expect(opened).toEqual(['other order@3']);
  search('Alternate');
  expect(screen.queryByTestId('game-history-record')).toBeNull();
  expect(screen.queryByTestId('history-continuation')).toBeNull();
  search('');
  expect(screen.getAllByTestId('history-continuation')).toHaveLength(2);
  choose('Exact move order');
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(2);
});
