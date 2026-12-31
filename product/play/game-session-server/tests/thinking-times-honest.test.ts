import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { looksEvenlyTimed } from '@product/fair-play-server/even-timing';
import {
  type SideThinkingTimes,
  thinkingTimesBySide,
  thinkingTimesOf,
} from '@product/game-matchmaking-shared/rate-finished-game';
import { timeControlOf } from '@product/game-matchmaking-shared/time-control';

type Clocks = {
  readonly control: string;
  readonly white: string;
  readonly black: string;
};

const RECORDED: readonly Clocks[] = JSON.parse(
  readFileSync(
    new URL('./fixtures/honest-clocks.json', import.meta.url),
    'utf8'
  )
);

const HONEST = RECORDED.map(({ control, white, black }) => ({
  control,
  spent: [secondsOf(white), secondsOf(black)] as const,
}));

function secondsOf(text: string): number[] {
  return (text.match(/../g) ?? []).map((pair) => Number.parseInt(pair, 36));
}

function measured({ control, spent }: (typeof HONEST)[number]) {
  const clock = timeControlOf(control);
  if (clock === null) return [];
  const left = [clock.minutes * 60, clock.minutes * 60];
  const plies = spent[0].length + spent[1].length;
  const turns = Array.from({ length: plies }, (_, ply) => {
    const seat = ply % 2;
    const seconds = spent[seat]?.[Math.floor(ply / 2)] ?? 0;
    const remaining = (left[seat] ?? 0) - seconds;
    left[seat] = remaining + clock.incrementSeconds;
    return `${ply + 1},${seat === 0 ? 'white' : 'black'},${seconds * 1_000},${Math.max(0, remaining) * 1_000};`;
  });
  return thinkingTimesBySide(
    {
      outcome: 'white',
      stakes: 'rated',
      seat_changes: null,
      time_control: control,
      revision: plies,
      white_id: 'alice',
      black_id: 'bob',
    },
    turns.join('')
  );
}

const honest: readonly SideThinkingTimes[] = HONEST.flatMap(measured);

test('at most one honest person in a hundred matches looks evenly timed', () => {
  const flagged = honest.filter(looksEvenlyTimed).length;
  expect(honest.length).toBeGreaterThan(700);
  expect(flagged / honest.length).toBeLessThanOrEqual(0.01);
});

test('honest thinking is far more uneven than the rule asks for', () => {
  const spreads = honest
    .map((times) => times.spreadPermille)
    .sort((a, b) => a - b);
  expect(spreads[Math.floor(spreads.length / 20)]).toBeGreaterThan(300);
});

function bell(seed: number) {
  let state = seed;
  const draw = () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
  return (middle: number, width: number) =>
    middle + width * (Array.from({ length: 12 }, draw).reduce(sum) - 6);
}

const sum = (total: number, value: number) => total + value;

function caughtAmong(middleMs: number, widthMs: number): number {
  const next = bell(7);
  const games = Array.from({ length: 400 }, () =>
    thinkingTimesOf(
      Array.from({ length: 30 }, () => Math.max(0, next(middleMs, widthMs)))
    )
  );
  return games.filter((times) => times !== null && looksEvenlyTimed(times))
    .length;
}

test('a steady relay is caught nearly always, and a relay that varies its pace is not', () => {
  expect(caughtAmong(6_000, 1_500)).toBeGreaterThan(360);
  expect(caughtAmong(7_000, 5_000)).toBeLessThan(40);
});
