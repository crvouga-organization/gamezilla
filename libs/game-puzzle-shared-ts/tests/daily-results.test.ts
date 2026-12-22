import { describe, expect, test } from 'bun:test';
import {
  countsForDay,
  type DailyResultRow,
  dailyScore,
  dailyStreak,
  NO_DAILY_STREAK,
} from '@libs/game-puzzle-shared-ts/daily-results';
import { UTC_DAY_MS } from '@pkgs/turn-game-shared-ts/daily-puzzles';

const DAY = Date.UTC(2026, 11, 20) / UTC_DAY_MS;
const at = (day: number, time: string) =>
  new Date(day * UTC_DAY_MS).toISOString().replace('00:00:00.000', time);

function row(changes: Partial<DailyResultRow> = {}): DailyResultRow {
  const day = changes.day ?? DAY;
  return {
    id: `alice:game:${day}`,
    owner_id: 'alice',
    game_id: 'game',
    day,
    puzzle_id: 'one',
    outcome: 'solved',
    moves: null,
    duration_ms: null,
    hints: 0,
    stars: null,
    started_at: at(day, '12:00:00.000'),
    finished_at: at(day, '12:01:30.000'),
    solved_at: at(day, '12:01:30.000'),
    ...changes,
  };
}

describe('which day a solve belongs to', () => {
  test('the day runs from midnight to midnight UTC', () => {
    expect(countsForDay(row({ solved_at: at(DAY, '00:00:00.000') }))).toBe(
      true
    );
    expect(countsForDay(row({ solved_at: at(DAY, '23:59:59.999') }))).toBe(
      true
    );
    expect(
      countsForDay(
        row({
          started_at: at(DAY + 1, '00:00:00.000'),
          solved_at: at(DAY + 1, '00:00:30.000'),
        })
      )
    ).toBe(false);
    expect(
      countsForDay(row({ solved_at: at(DAY - 1, '23:59:59.999') }))
    ).toBe(false);
  });

  test('a puzzle opened before midnight still counts for an hour after it', () => {
    const opened = { started_at: at(DAY, '23:59:00.000') };
    expect(
      countsForDay(row({ ...opened, solved_at: at(DAY + 1, '00:59:59.999') }))
    ).toBe(true);
    expect(
      countsForDay(row({ ...opened, solved_at: at(DAY + 1, '01:00:00.000') }))
    ).toBe(false);
  });

  test('an unsolved puzzle never counts, whatever is known about it', () => {
    expect(countsForDay(row({ outcome: 'missed', solved_at: null }))).toBe(
      false
    );
    expect(countsForDay(row({ started_at: null }))).toBe(true);
  });
});

describe('days in a row', () => {
  const days = (...list: number[]) => list.map((day) => row({ day }));

  test('nobody has a streak before the first solve', () => {
    expect(dailyStreak([], DAY)).toEqual(NO_DAILY_STREAK);
  });

  test('today is not missed until it is over', () => {
    const rows = days(DAY - 3, DAY - 2, DAY - 1);
    expect(dailyStreak(rows, DAY)).toEqual({
      current: 3,
      best: 3,
      today: false,
    });
    expect(dailyStreak([...rows, ...days(DAY)], DAY)).toEqual({
      current: 4,
      best: 4,
      today: true,
    });
    expect(dailyStreak(rows, DAY + 1).current).toBe(0);
  });

  test('a missed day starts again and keeps the best run', () => {
    expect(
      dailyStreak(days(DAY - 9, DAY - 8, DAY - 7, DAY - 5, DAY), DAY)
    ).toEqual({ current: 1, best: 3, today: true });
  });

  test('two games on one day are one day, in any order', () => {
    const rows = [
      row({ day: DAY }),
      row({ day: DAY - 1, game_id: 'other' }),
      row({ day: DAY, game_id: 'other' }),
    ];
    expect(dailyStreak(rows, DAY)).toEqual(
      dailyStreak(rows.toReversed(), DAY)
    );
    expect(dailyStreak(rows, DAY).current).toBe(2);
  });

  test('a puzzle solved after its day does not mend a broken run', () => {
    const late = row({
      day: DAY - 1,
      started_at: at(DAY, '09:00:00.000'),
      finished_at: at(DAY, '09:05:00.000'),
      solved_at: at(DAY, '09:05:00.000'),
    });
    expect(
      dailyStreak([...days(DAY - 2, DAY), late], DAY)
    ).toEqual({ current: 1, best: 1, today: true });
  });
});

describe('the scored try', () => {
  test('stars come from the board when it has them and from hints when not', () => {
    expect(dailyScore(row({ stars: 2 })).stars).toBe(2);
    expect(dailyScore(row({ hints: 0 })).stars).toBe(3);
    expect(dailyScore(row({ hints: 1 })).stars).toBe(2);
    expect(dailyScore(row({ outcome: 'missed' })).stars).toBeNull();
  });

  test('time is what was counted, or start to finish for a puzzle not left open', () => {
    expect(dailyScore(row({ duration_ms: 4000 })).durationMs).toBe(4000);
    expect(dailyScore(row()).durationMs).toBe(90_000);
    expect(
      dailyScore(row({ finished_at: at(DAY, '23:00:00.000') })).durationMs
    ).toBeNull();
    expect(dailyScore(row({ started_at: null })).durationMs).toBeNull();
  });

  test('a puzzle missed at first and solved on a later try says so', () => {
    expect(dailyScore(row({ outcome: 'missed' }))).toMatchObject({
      solved: false,
      solvedLater: true,
      counts: true,
    });
  });
});
