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
import {
  clockBand,
  clockShare,
  finalBalance,
} from '@product/game-session-client/history-clock';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

const timed = {
  moves: [{ label: '4', before: 'c4:1:', after: 'c4:1:3' }],
  result: 'won' as const,
  timeControl: { minutes: 5, incrementSeconds: 3, daysPerMove: 0 },
};

test('final balances never claim a correspondence reset, aborted game, or unknown value is remaining time', () => {
  for (const record of [
    { ...timed, timeControl: { ...timed.timeControl, daysPerMove: 1 } },
    ...[0, -1, Infinity, Number.NaN].map((minutes) => ({
      ...timed,
      timeControl: { ...timed.timeControl, minutes },
    })),
    { ...timed, timeControl: null },
    { ...timed, moves: [] },
    { ...timed, result: 'aborted' as const },
  ]) {
    expect(finalBalance(record, 0)).toBeUndefined();
    expect(clockShare(record, 300000)).toBeUndefined();
  }
  for (const invalid of [null, undefined, -1, Number.NaN, Infinity]) {
    expect(finalBalance(timed, invalid)).toBeUndefined();
  }
});

test('time left includes increments and respects exact boundaries', () => {
  const group = (ms: number) => clockBand(clockShare(timed, ms));
  expect(group(0)).toBe('No time left');
  expect(group(1)).toBe('Under 10% left');
  expect(group(29999)).toBe('Under 10% left');
  expect(group(30000)).toBe('10% to under 50% left');
  expect(group(149999)).toBe('10% to under 50% left');
  expect(group(150000)).toBe('50% or more left');
  expect(group(309000)).toBe('50% or more left');
  expect(clockShare(timed, 309000)).toBe(1.03);
});

function record(
  id: string,
  ms: number | null,
  outcome: GameHistoryRow['outcome']
): GameHistoryRow {
  return {
    id,
    players: [],
    label: id,
    outcome,
    endedAt: null,
    clockShare: clockShare(timed, ms),
  };
}
function mount(width: number) {
  const clock = createHarnessClock();
  const opened: string[] = [];
  const records = [
    record('late', 5000, 'lost'),
    record('close', 1, 'won'),
    record('spectator', 3, null),
    record('cancel', 0, 'cancelled'),
    record('no clock', null, 'won'),
    record('out', 0, 'draw'),
  ];
  const controls = createHistoryControls();
  renderWithI18n(() => (
    <ClockProvider clock={clock.clock} timers={clock.timers}>
      <TaskContext scope="content" viewport={{ width, height: 720 }}>
        <GameHistoryScreenView
          controls={controls}
          records={records}
          statistics={{ wins: 2, losses: 1, draws: 1 }}
          loading={false}
          onSelect={(id) => opened.push(id)}
        />
      </TaskContext>
    </ClockProvider>
  ));
  return { opened, back: controls.back };
}
function click(text: string) {
  fireEvent.click(
    screen.queryByRole('button', { name: text }) ?? screen.getByText(text)
  );
  flush();
}
for (const width of [320, 1280])
  test('review games by clock pressure at ' + width, () => {
    const { opened, back } = mount(width);
    click('History menu');
    click('Compare results');
    click('Time left');
    const choices = screen.getAllByTestId('performance-group');
    expect(choices).toHaveLength(2);
    expect(choices[0]?.textContent).toContain('1 win');
    expect(choices[0]?.textContent).toContain('1 loss');
    click('No time left');
    fireEvent.click(screen.getByTestId('game-history-record'));
    expect(opened).toEqual(['out']);
    back()?.();
    flush();
    click('Under 10% left');
    expect(screen.getAllByTestId('game-history-record')).toHaveLength(2);
  });
