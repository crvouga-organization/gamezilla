import { expect, test } from 'bun:test';
import { playMultiplayerMove } from '@product/game-matchmaking-shared/game';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  clockLeftMs,
  multiplayerDeadlineMs,
  pauseMultiplayerClock,
  resumeMultiplayerClock,
  settleMultiplayerClock,
} from '@product/game-matchmaking-shared/multiplayer-clock';
import { TIME_CONTROLS } from '@product/game-matchmaking-shared/time-control';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';
import { MULTISEAT_GAMES, multiseatGame } from './multiseat-fixture';

const seats = [
  ['alice', 'white'],
  ['bob', 'black'],
  ['carol', 'red'],
  ['dave', 'blue'],
] as const;
const start = 900_000_000;

function move(game: MultiplayerGame, nowMs: number) {
  return playMultiplayerMove(
    game,
    { actorId: game.turn, revision: game.revision, uci: 'step', nowMs },
    MULTISEAT_GAMES
  ).game;
}

function checkDeadline(game: MultiplayerGame, deadline: number) {
  expect(multiplayerDeadlineMs(game)).toBe(deadline);
  expect(settleMultiplayerClock(game, deadline - 1, MULTISEAT_GAMES)).toBe(
    game
  );
  expect(() => move(game, deadline)).toThrow('game is over');
  const ended = settleMultiplayerClock(game, deadline, MULTISEAT_GAMES);
  expect(ended.outcome).toBe('draw');
  expect(ended.reason).toBe(
    game.revision < 4 ? 'first move missed' : 'timeout'
  );
  expect(settleMultiplayerClock(ended, deadline + 1, MULTISEAT_GAMES)).toBe(
    ended
  );
  expect(multiplayerDeadlineMs(ended)).toBeNull();
}

test('all clocks enforce the opening and active turn deadlines at the exact millisecond', () => {
  for (const { id } of TIME_CONTROLS) {
    const daily = id.endsWith('d');
    const full = daily
      ? Number(id.slice(0, -1)) * 86_400_000
      : Number(id.split('+')[0]) * 60_000;
    const increment = daily ? 0 : Number(id.split('+')[1]) * 1000;
    let game = multiseatGame({
      clock_at_ms: start,
      time_control: 'four-seat-reference/' + id,
      white_ms: full,
      black_ms: full,
      red_ms: full,
      blue_ms: full,
    });
    let at = start;
    for (const [actor] of seats) {
      expect(game.turn).toBe(actor);
      checkDeadline(game, at + (daily ? full : 30_000));
      at += 1000;
      game = move(game, at);
      expect(game.clock_at_ms).toBe(at);
      for (const [, side] of seats) expect(game[`${side}_ms`]).toBe(full);
    }
    checkDeadline(game, at + full);
    const moved = move(game, at + full - 1);
    expect(moved.white_ms).toBe(daily ? full : 1 + increment);
    expect(moved.black_ms).toBe(full);
    expect(multiplayerDeadlineMs(moved)).toBe(at + full * 2 - 1);
  }
});

test('delayed and paused observations never mint time or debit another seat', () => {
  assertProperty(
    'monotone turn anchors and independent seat balances',
    fc.property(
      fc.integer({ min: -180_000, max: 179_999 }),
      fc.integer({ min: 0, max: 179_999 }),
      (offset, pause) => {
        for (const [index, [turn, side]] of seats.entries()) {
          const game = multiseatGame({
            clock_at_ms: start,
            revision: index + 4,
            fen: 'four-seat-reference:' + String(index + 4),
            turn,
          });
          const now = start + offset;
          const paused = { ...game, paused_at_ms: start + pause };
          expect(clockLeftMs(paused, side, start + 500_000)).toBe(
            180_000 - pause
          );
          expect(multiplayerDeadlineMs(paused)).toBeNull();
          expect(
            settleMultiplayerClock(paused, start + 500_000, MULTISEAT_GAMES)
          ).toBe(paused);
          const moved = move(game, now);
          expect(moved.clock_at_ms).toBe(Math.max(start, now));
          for (const [, seat] of seats) {
            const elapsed = seat === side && now > start ? offset : 0;
            expect(clockLeftMs(game, seat, now)).toBe(180_000 - elapsed);
            expect(moved[`${seat}_ms`]).toBe(
              180_000 - elapsed + (seat === side ? 2000 : 0)
            );
          }
        }
      }
    ),
    {
      examples: [
        [-3000, 2500],
        [1000, 0],
      ],
      numRuns: 80,
    }
  );
});

test('resuming an active clock preserves the frozen balance and exact deadline', () => {
  assertProperty(
    'resuming never credits elapsed time or charges paused time',
    fc.property(
      fc.integer({ min: -20_000, max: 179_999 }),
      fc.integer({ min: -50_000, max: 500_000 }),
      (pauseOffset, resumeOffset) => {
        const pauseAt = start + Math.max(0, pauseOffset);
        const resumeAt = Math.max(pauseAt, start + resumeOffset);
        for (const [index, [turn, side]] of seats.entries()) {
          const daily = index % 2 === 0;
          const full = daily ? 86_400_000 : 180_000;
          const game = multiseatGame({
            revision: daily ? index : index + 4,
            time_control: daily ? '1d' : '3+2',
            clock_at_ms: start,
            turn,
            white_ms: full,
            black_ms: full,
            red_ms: full,
            blue_ms: full,
          });
          const pause = pauseMultiplayerClock(game, start + pauseOffset);
          const resume = resumeMultiplayerClock(pause, start + resumeOffset);
          const left = full - (pauseAt - start);
          expect(clockLeftMs(pause, side, start + resumeOffset)).toBe(left);
          expect(clockLeftMs(resume, side, start + resumeOffset)).toBe(left);
          expect(clockLeftMs(resume, side, resumeAt + 1)).toBe(left - 1);
          expect(multiplayerDeadlineMs(resume)).toBe(resumeAt + left);
          expect(resumeMultiplayerClock(resume, resumeAt + 1)).toBe(resume);
          for (const [, other] of seats)
            if (other !== side) expect(resume[`${other}_ms`]).toBe(full);
        }
      }
    ),
    {
      examples: [
        [250, 100],
        [0, 500],
        [1000, 3000],
      ],
      numRuns: 80,
    }
  );
});

test('pausing an opening or setup only shifts its separate deadline', () => {
  for (const setup of [null, 'white']) {
    const game = multiseatGame({ clock_at_ms: start, setup_ready: setup });
    const paused = pauseMultiplayerClock(game, start + 1000);
    const resumed = resumeMultiplayerClock(paused, start + 3000);
    expect(multiplayerDeadlineMs(resumed)).toBe(
      start + 2000 + (setup === null ? 30_000 : 120_000)
    );
    expect(resumed.white_ms).toBe(180_000);
  }
});

test('duplicate pauses cannot rewind or advance the frozen clock', () => {
  const game = multiseatGame({ revision: 4, clock_at_ms: start });
  const paused = pauseMultiplayerClock(game, start + 250);
  for (const at of [start - 100, start + 100, start + 3000]) {
    const duplicate = pauseMultiplayerClock(paused, at);
    expect(duplicate).toBe(paused);
    expect(clockLeftMs(duplicate, 'white', at)).toBe(179_750);
    expect(multiplayerDeadlineMs(duplicate)).toBeNull();
  }
  const early = pauseMultiplayerClock(game, start - 100);
  expect(early.paused_at_ms).toBe(start);
  expect(clockLeftMs(early, 'white', start + 3000)).toBe(180_000);
});

test('resuming without a clock anchor clears the pause without starting a timer', () => {
  const game = multiseatGame({ revision: 4, clock_at_ms: null });
  const paused = pauseMultiplayerClock(game, start);
  expect(paused.paused_at_ms).toBe(start);
  const resumed = resumeMultiplayerClock(paused, start + 3000);
  expect(resumed).toEqual(game);
  expect(multiplayerDeadlineMs(resumed)).toBeNull();
  expect(clockLeftMs(resumed, 'white', start + 500_000)).toBe(180_000);
  expect(
    settleMultiplayerClock(resumed, start + 500_000, MULTISEAT_GAMES)
  ).toBe(resumed);
});
