import { afterEach, expect, test } from 'bun:test';
import type { GameHistoryRow } from '@product/game-session-client/game-history-screen-view';
import { HistoryTimeTrends } from '@product/game-session-client/history-time-trends';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function game(day: number, spentMs: number, ply = 3): GameHistoryRow {
  return {
    id: 'game-' + day,
    label: 'Game ' + day,
    players: [],
    outcome: day % 2 ? 'won' : 'lost',
    clock: '5+3',
    notation: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'],
    turnUse: { ply, spentMs },
    endedAt: new Date(Date.UTC(2026, 0, day)).toISOString(),
  };
}

function mount(initial: readonly GameHistoryRow[]) {
  const opened: [string, number | undefined][] = [];
  const [rows, setRows] = createSignal(initial);
  const view = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 320, height: 720 }}>
      <HistoryTimeTrends
        rows={rows()}
        onSelect={(id, ply) => opened.push([id, ply])}
      />
    </TaskContext>
  ));
  return {
    opened,
    text: () => view.container.textContent,
    filter(next: readonly GameHistoryRow[]) {
      setRows(next);
      flush();
    },
  };
}

test('uses the newest two sets of five by date and opens the longest turn in the latest set', () => {
  const view = mount([
    game(9, 11_200),
    game(5, 120_000),
    game(2, 6345),
    game(10, 12_001),
    game(4, 61_100),
    game(1, 180_000),
    game(3, 71_310),
    game(7, 21_500),
    game(11, 65_000),
    game(6, 15_020),
    { ...game(8, 90_102, 5), outcome: 'draw' },
  ]);
  expect(view.text()).toContain('Latest five 0:21.500');
  expect(view.text()).toContain('Previous five 1:01.100');
  expect(view.text()).toContain('move 5, Bb5');
  fireEvent.click(screen.getByTestId('history-trend-1'));
  expect(view.opened).toEqual([['game-8', 5]]);
});

function series(clock: string, variant?: string) {
  return Array.from({ length: 10 }, (_, i) => ({
    ...game(i + 1, 1000 + i),
    id: [clock, variant, i + 1].join('/'),
    clock,
    variant,
  }));
}

test('incomplete and nonpersonal records cannot supply the tenth timed game', () => {
  const nine = series('5+3').slice(0, 9);
  const view = mount([
    ...nine,
    { ...game(11, 5000), endedAt: null },
    { ...game(12, 5000), endedAt: 'unknown' },
    { ...game(13, 5000), outcome: null },
    { ...game(14, 5000), outcome: 'team' },
    { ...game(15, 5000), outcome: 'cancelled' },
    { ...game(16, 5000), turnUse: undefined },
    { ...game(17, 5000), notation: [] },
    game(18, Number.NaN),
    game(19, Infinity),
    game(20, -1),
    game(21, 0),
    game(22, 8000, 6),
    ...series('3+2').map((row) => ({ ...row, clock: undefined })),
  ]);
  expect(screen.queryByTestId('history-trend-1')).toBeNull();
  view.filter([...nine, game(10, 4500)]);
  expect(screen.getByTestId('history-trend-1')).toBeTruthy();
});

test('filtering preserves the exact clock and variant groups and updates replay targets', () => {
  const base = series('5+3');
  const variant = series('5+3', 'Alternate');
  const faster = series('5+0', 'Alternate');
  const view = mount([...base, ...variant, ...faster]);
  expect(screen.queryAllByTestId(/^history-trend-\d+$/)).toHaveLength(3);
  view.filter([...base.slice(1), ...variant, ...faster.slice(1)]);
  expect(screen.queryByTestId('history-trend-2')).toBeNull();
  expect(view.text()).toContain('Alternate');
  expect(view.text()).toContain('5+3');
  fireEvent.click(screen.getByTestId('history-trend-1'));
  view.filter(faster);
  fireEvent.click(screen.getByTestId('history-trend-1'));
  expect(view.opened).toEqual([
    ['5+3/Alternate/10', 3],
    ['5+0/Alternate/10', 3],
  ]);
  view.filter([...base.slice(1), ...variant.slice(1), ...faster.slice(1)]);
  expect(screen.queryByTestId('history-trend-1')).toBeNull();
});
