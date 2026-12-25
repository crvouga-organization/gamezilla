import { afterEach, expect, test } from 'bun:test';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { longestOwnTurn } from '../src/history-turns';
import {
  clockText,
  LongestTurns,
  longestTurns,
  ReplayTime,
  replayTime,
} from '../src/replay-time';
import type { GameHistoryRecord } from '../src/use-game-records';
import { useReplayMoves } from '../src/use-replay-moves';
import { renderPendingFrame } from './frame-pending-status-fixture';

afterEach(cleanup);

const zero = { side: 'black', spentMs: 0, remainingMs: 300_000 } as const;
const white = { side: 'white', spentMs: 1040, remainingMs: 298_960 } as const;
const black = { side: 'black', spentMs: 65_050, remainingMs: 234_950 } as const;
const times = [
  zero,
  white,
  undefined,
  black,
  { ...white, remainingMs: 297_920 },
  { ...black, spentMs: 1, remainingMs: 234_949 },
];
const actions = ['a', 'b', 'c', 'd', 'e', 'f'];
const control = { minutes: 5, incrementSeconds: 0, daysPerMove: 0 };
const record: GameHistoryRecord = {
  id: 'timed',
  position: 'fixture:6',
  participants: [
    { side: 'white', person: 'alice', bot: false, local: true },
    { side: 'black', person: 'bob', bot: false, local: true },
  ],
  result: 'draw',
  winners: [],
  reason: 'agreement',
  moves: actions.map((action, index) => ({
    before: 'fixture:' + index,
    after: 'fixture:' + (index + 1),
    label: action.toUpperCase(),
    action,
  })),
  actions,
  turnTimes: times,
  timeControl: control,
  setup: null,
  hand: null,
  endedAt: null,
  matched: false,
};

test('measured zeros remain visible even where other readings are missing', () => {
  expect(replayTime(record, 0)).toEqual(zero);
  expect(replayTime(record, 2)).toBeUndefined();
  expect(replayTime(record, 3)).toEqual(black);
  expect(replayTime(record, actions.length)).toBeUndefined();
  const expired = { ...zero, remainingMs: 0 };
  expect(
    replayTime({ ...record, turnTimes: [expired, ...times.slice(1)] }, 0)
  ).toEqual(expired);
});

test('invalid clocks, unmeasured turns, and mismatched recordings yield no reading', () => {
  const invalid: Partial<GameHistoryRecord>[] = [
    { turnTimes: undefined },
    { turnTimes: [zero] },
    { result: 'aborted' },
    { timeControl: null },
    { untimed: true },
    { timeControl: { ...control, minutes: Number.NaN } },
    { timeControl: { ...control, minutes: Infinity } },
    { timeControl: { ...control, minutes: 0 } },
    { timeControl: { ...control, daysPerMove: 1 } },
    { actions: ['z', ...actions.slice(1)] },
    { participants: record.participants.slice(0, 1) },
  ];
  for (const change of invalid)
    expect(replayTime({ ...record, ...change }, 0)).toBeUndefined();
  for (const value of [-1, Number.NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    for (const key of ['spentMs', 'remainingMs']) {
      const turnTimes = [{ ...zero, [key]: value }, ...times.slice(1)];
      expect(replayTime({ ...record, turnTimes }, 0)).toBeUndefined();
    }
  }
});

test('personal history ignores another side, missing owners and games played by stand-ins', () => {
  expect(longestOwnTurn(record, 'white')).toEqual({ ply: 2, spentMs: 1040 });
  expect(longestOwnTurn(record, 'black')).toEqual({ ply: 4, spentMs: 65_050 });
  expect(longestOwnTurn(record, undefined)).toBeUndefined();
  expect(
    longestOwnTurn({ ...record, hadStandIn: true }, 'black')
  ).toBeUndefined();
  expect(
    longestOwnTurn({ ...record, result: 'aborted' }, 'white')
  ).toBeUndefined();
});

test('move times preserve three decimal places and round up across a minute', () => {
  expect(clockText(0, true)).toBe('0:00.000');
  expect(clockText(0.2, true)).toBe('0:00.001');
  expect(clockText(59_999.1, true)).toBe('1:00.000');
  expect(clockText(65_040, true)).toBe('1:05.040');
  expect(clockText(65_040)).toBe('1:05.04');
  expect(clockText(0)).toBe('0:00');
});

test('the longest positive turn for each side is ranked by time, keeping the first tie', () => {
  const moves = times.map((time) => ({
    label: 'Turn',
    time: time && {
      ...time,
      sideLabel: time.side === 'black' ? 'West' : 'East',
    },
  }));
  expect(longestTurns(moves)).toEqual([
    { ply: 4, time: { ...black, sideLabel: 'West' } },
    { ply: 2, time: { ...white, sideLabel: 'East' } },
  ]);
  expect(longestTurns(moves.slice(0, 1))).toEqual([]);
});

const clock = 'game-history-move-clock';
const longest = 'game-history-longest';

function mount(input = record) {
  const [ply, seek] = createSignal(0);
  renderPendingFrame(() => {
    const moves = useReplayMoves()(input);
    return (
      <TaskContext scope="task">
        <ReplayTime moves={moves} ply={ply()} />
        <LongestTurns moves={moves} ply={ply()} seek={seek} />
      </TaskContext>
    );
  });
  return {
    ply,
    seek(next: number) {
      seek(next);
      flush();
    },
    click(id: string) {
      fireEvent.click(screen.getByTestId(id));
      flush();
    },
  };
}

test('the displayed clock follows the actual mover, hides gaps, and clears on rewind', () => {
  const ui = mount();
  expect(screen.queryByTestId(clock)).toBeNull();
  ui.seek(1);
  expect(screen.getByTestId(clock).textContent).toBe(
    'black · Spent 0:00.000 · After move 5:00.000'
  );
  ui.seek(2);
  expect(screen.getByTestId(clock).textContent).toBe(
    'white · Spent 0:01.040 · After move 4:58.960'
  );
  ui.seek(3);
  expect(screen.queryByTestId(clock)).toBeNull();
  ui.seek(actions.length);
  ui.click(longest);
  expect(screen.getByTestId(longest + '-white').textContent).toBe(
    'white · Move 2 · 0:01.040'
  );
  expect(screen.getByTestId(longest + '-black').textContent).toBe(
    'black · Move 4 · 1:05.050'
  );
  ui.seek(0);
  expect(screen.queryByTestId(clock)).toBeNull();
  expect(screen.queryByTestId(longest)).toBeNull();
  expect(screen.queryByTestId(longest + '-white')).toBeNull();
});

test('choosing a longest turn seeks the recorded ply and closes the list', () => {
  const ui = mount();
  ui.seek(actions.length);
  expect(screen.getByTestId(longest).getAttribute('aria-haspopup')).toBe(
    'dialog'
  );
  expect(screen.queryByTestId(longest + '-black')).toBeNull();
  ui.click(longest);
  ui.click(longest + '-black');
  expect(ui.ply()).toBe(4);
  expect(screen.getByTestId(clock).textContent).toBe(
    'black · Spent 1:05.050 · After move 3:54.950'
  );
  expect(screen.queryByTestId(longest)).toBeNull();
  ui.seek(actions.length);
  expect(screen.queryByTestId(longest + '-black')).toBeNull();
  ui.click(longest);
  ui.click(longest + '-white');
  expect(ui.ply()).toBe(2);
});

test('an untimed record offers neither per-move readings nor longest turns', () => {
  const ui = mount({ ...record, turnTimes: undefined, timeControl: null });
  ui.seek(actions.length);
  expect(screen.queryByTestId(clock)).toBeNull();
  expect(screen.queryByTestId(longest)).toBeNull();
});
