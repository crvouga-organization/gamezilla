import { describe, expect, test } from 'bun:test';
import {
  thinkingTimesBySide,
  thinkingTimesOf,
} from '@product/game-matchmaking-shared/rate-finished-game';

const GAME = {
  outcome: 'white' as const,
  stakes: 'rated',
  seat_changes: null,
  time_control: '10+0',
  revision: 60,
  white_id: 'alice',
  black_id: 'bob',
};

type Turn = readonly [side: string, spentMs: number, remainingMs: number];

function written(turn: (ply: number) => Turn, plies = 60): string {
  return Array.from({ length: plies - 2 }, (_, index) => {
    const ply = index + 3;
    return `${[ply, ...turn(ply)].join(',')};`;
  }).join('');
}

const seatOf = (ply: number) => (ply % 2 === 1 ? 'white' : 'black');

const steadyWhite = written((ply) =>
  ply % 2 === 1
    ? ['white', 6_000 + (ply % 5) * 100, 400_000]
    : ['black', ply % 4 === 0 ? 700 : 15_000, 400_000]
);

describe('what is measured in one list of turns', () => {
  test('the middle, the spread and the share answered at once', () => {
    const spent = [...Array(12).fill(4_000), ...Array(8).fill(1_000)];
    expect(thinkingTimesOf(spent)).toEqual({
      turns: 20,
      medianMs: 4_000,
      spreadPermille: 600,
      quickPermille: 400,
    });
  });

  test('turns that all took as long have no spread', () => {
    expect(thinkingTimesOf(Array(15).fill(5_000))).toMatchObject({
      medianMs: 5_000,
      spreadPermille: 0,
      quickPermille: 0,
    });
    expect(thinkingTimesOf(Array(15).fill(0))).toMatchObject({
      medianMs: 0,
      spreadPermille: 0,
      quickPermille: 1_000,
    });
  });

  test('fourteen turns are too few to say anything', () => {
    expect(thinkingTimesOf(Array(14).fill(5_000))).toBeNull();
  });
});

describe('what is measured in one match', () => {
  test('each side is measured on its own turns after the opening', () => {
    const [white, black] = thinkingTimesBySide(GAME, steadyWhite);
    expect(white).toMatchObject({ side: 'white', turns: 25, quickPermille: 0 });
    expect(black).toMatchObject({ side: 'black', turns: 25 });
    expect(black?.quickPermille).toBeGreaterThan(400);
    expect(white?.spreadPermille).toBeLessThan(50);
  });

  test('time trouble is left out, because everybody hurries there', () => {
    const scramble = written((ply) => [
      seatOf(ply),
      ply > 40 ? 900 : 9_000,
      ply > 40 ? 30_000 : 200_000,
    ]);
    const [white] = thinkingTimesBySide(GAME, scramble);
    expect(white).toMatchObject({ turns: 15, quickPermille: 0 });
  });

  test.each([
    ['a casual game', { stakes: 'casual' }],
    ['a game that was called off', { outcome: 'aborted' as const }],
    ['a game still being played', { outcome: 'ongoing' as const }],
    ['a game the computer finished for somebody', { seat_changes: 1 }],
    ['a daily game', { time_control: '1d' }],
    ['a game without a clock', { time_control: null }],
    ['a match without turns', { time_control: 'pong/play' }],
    ['a short game', { revision: 38 }],
  ])('%s is not measured', (_name, patch) => {
    const turnTimes = written(
      (ply) => [seatOf(ply), 6_000, 400_000],
      { ...GAME, ...patch }.revision
    );
    expect(thinkingTimesBySide({ ...GAME, ...patch }, turnTimes)).toEqual([]);
  });

  test.each([null, undefined, '', 'nonsense'])(
    'a match whose times were not kept is not measured: %p',
    (turnTimes) => {
      expect(thinkingTimesBySide(GAME, turnTimes)).toEqual([]);
    }
  );

  test('every seat of a bigger table is measured', () => {
    const sides = ['white', 'black', 'red', 'blue'] as const;
    const table = { ...GAME, red_id: 'carol', blue_id: 'dave', revision: 100 };
    const turnTimes = written(
      (ply) => [sides[(ply - 1) % 4] ?? 'white', 5_000, 400_000],
      100
    );
    expect(
      thinkingTimesBySide(table, turnTimes).map(({ side, turns }) => [
        side,
        turns,
      ])
    ).toEqual(sides.map((side) => [side, 20]));
  });
});
