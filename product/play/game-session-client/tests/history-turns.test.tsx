import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  createHistoryControls,
  type GameHistoryRow,
  GameHistoryScreenView,
} from '@product/game-session-client/game-history-screen-view';
import { longestOwnTurn } from '@product/game-session-client/history-turns';
import type { GameHistoryRecord } from '@product/game-session-client/use-game-records';
import { countOutcomes } from '@product/game-session-client/use-history-search';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

test('each game contributes the longest measured turn by the selected player', () => {
  const game: GameHistoryRecord = {
    id: 'opening',
    position: 'fixture:3',
    participants: [
      { side: 'white', person: 'alice', bot: false, local: false },
      { side: 'black', person: 'bob', bot: false, local: false },
    ],
    result: 'draw',
    winners: [],
    reason: 'agreement',
    moves: ['e4', 'e5', 'Nf3'].map((label, i) => ({
      label,
      before: 'fixture:' + i,
      after: 'fixture:' + (i + 1),
    })),
    turnTimes: [
      { side: 'white', spentMs: 2000, remainingMs: 58_000 },
      { side: 'black', spentMs: 30_000, remainingMs: 30_000 },
      { side: 'white', spentMs: 4000, remainingMs: 54_000 },
    ],
    timeControl: { minutes: 1, incrementSeconds: 0, daysPerMove: 0 },
    setup: null,
    hand: null,
    endedAt: null,
    matched: false,
  };
  expect(longestOwnTurn(game, 'white')).toEqual({ ply: 3, spentMs: 4000 });
  expect(longestOwnTurn(game, undefined)).toBeUndefined();
  expect(
    longestOwnTurn({ ...game, hadStandIn: true }, 'white')
  ).toBeUndefined();
});

function record(
  id: string,
  outcome: GameHistoryRow['outcome'],
  spentMs?: number,
  ply = 3
): GameHistoryRow {
  return {
    id,
    outcome,
    players: [],
    label: id,
    endedAt: null,
    clockShare: 0.25,
    notation: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4'],
    turnUse: spentMs === undefined ? undefined : { ply, spentMs },
  };
}

const excluded = [
  record('missing', 'won'),
  record('instant', 'draw', 0),
  record('aborted', 'cancelled', 90_000),
  record('watched', null, 80_000),
];

function click(id: string) {
  fireEvent.click(screen.getByTestId(id));
  flush();
}

function compare(width: number, records: GameHistoryRow[]) {
  const clock = createHarnessClock();
  const opened: [string, number | undefined][] = [];
  const controls = createHistoryControls();
  renderWithI18n(() => (
    <ClockProvider clock={clock.clock} timers={clock.timers}>
      <TaskContext scope="content" viewport={{ width, height: 720 }}>
        <GameHistoryScreenView
          controls={controls}
          records={records}
          statistics={countOutcomes(records)}
          loading={false}
          onSelect={(id, ply) => opened.push([id, ply])}
        />
      </TaskContext>
    </ClockProvider>
  ));
  click('history-menu');
  click('history-compare');
  expect(screen.queryByTestId('history-longest-turns')).toBeNull();
  click('history-time-left');
  return opened;
}

for (const width of [320, 1280])
  test(
    'the five longest personal turns open their exact game and move at ' +
      width,
    () => {
      const opened = compare(width, [
        record('shortest', 'lost', 2000, 6),
        record('middle', 'draw', 19_000, 1),
        ...excluded,
        record('longest', 'lost', 35_000, 7),
        record('fourth', 'won', 11_000, 5),
        record('second', 'won', 26_000, 2),
        record('fifth', 'draw', 7000, 4),
      ]);
      expect(screen.queryByTestId('history-turn-1')).toBeNull();
      click('history-longest-turns');
      expect(screen.queryByTestId('history-turn-6')).toBeNull();
      for (let rank = 1; rank <= 5; rank++) click('history-turn-' + rank);
      expect(opened).toEqual([
        ['longest', 7],
        ['second', 2],
        ['middle', 1],
        ['fourth', 5],
        ['fifth', 4],
      ]);
    }
  );

test('time left remains available without any measured personal turns to review', () => {
  compare(320, excluded);
  expect(screen.getByTestId('performance-group')).toBeTruthy();
  expect(screen.queryByTestId('history-longest-turns')).toBeNull();
  expect(screen.queryByTestId('history-turn-1')).toBeNull();
});

test('searching while the list is open updates the move and its replay target', () => {
  const opened = compare(320, [
    record('endgame', 'won', 42_000, 7),
    record('opening', 'lost', 4100, 3),
    ...excluded,
  ]);
  click('history-longest-turns');
  const search = screen.getByLabelText('Search game history');
  fireEvent.input(search, { target: { value: 'opening' } });
  flush();
  expect(screen.queryByTestId('history-turn-2')).toBeNull();
  const label = screen.getByTestId('history-turn-1').textContent;
  expect(label).toContain('Nf3');
  expect(label).toContain('0:04.100');
  click('history-turn-1');
  expect(opened).toEqual([['opening', 3]]);
  fireEvent.input(search, { target: { value: 'missing' } });
  flush();
  expect(screen.queryByTestId('history-longest-turns')).toBeNull();
});

test('collapsed longest turns stops checking when the first eligible turn is found', () => {
  let checked = 0;
  const rows = Array.from({ length: 50 }, (_, i) => ({
    ...record(String(i), 'draw'),
    get turnUse() {
      checked++;
      return { ply: 1, spentMs: 1000 + i };
    },
  }));
  const opened = compare(320, rows);
  expect(checked).toBeLessThan(5);
  click('history-longest-turns');
  click('history-turn-1');
  expect(opened).toEqual([['49', 1]]);
});
