import { expect, test } from 'bun:test';
import { isMessageEnvelope } from '@platform/message-shared/message';
import type {
  RoomCommandPayload,
  RoomState,
} from '@platform/room-shared/types';
import {
  DAILY_PUZZLE_SCREEN,
  PuzzlePlayAttr,
} from '@product/game-puzzle-shared/play-attr';
import {
  ClearPuzzlePlay,
  ResetPuzzlePlay,
  ShowPuzzleSolution,
  SkipPuzzlePlay,
  StartPuzzlePlay,
  StepBackPuzzlePlay,
  SubmitPuzzleMove,
} from '@product/game-puzzle-shared/play-messages';
import {
  puzzlePlayEventReducer,
  puzzlePlayInitialAttrs,
} from '@product/game-puzzle-shared/play-reducer';
import { PuzzleResultAttr } from '@product/game-puzzle-shared/play-result';
import { createPuzzlePlayCommandRouter } from '@product/game-puzzle-shared/play-router';
import { GamesRoomAttr } from '@product/spaces-shared/games';
import { SOLO_PILE_GAME as GAME } from './solver-only-game';

const commands = createPuzzlePlayCommandRouter((position) =>
  GAME.rules.recognizes(position) ? GAME : null
);

function apply(
  state: RoomState,
  command: RoomCommandPayload,
  id: string,
  at: { readonly ts: number; readonly madeAt?: number } = { ts: 1000 }
): RoomState {
  if (!isMessageEnvelope(command)) throw new Error('Expected an envelope');
  const result = commands.dispatch(
    state,
    {
      identity: 'solver',
      ...at,
      commandId: id,
      random: () => 0,
      authority: true,
    },
    command,
    () => {
      throw new Error('Unrecognized puzzle command');
    }
  );
  if (!result.ok)
    throw new Error(`Puzzle command refused: ${JSON.stringify(result.error)}`);
  return result.events.reduce<RoomState>((next, event) => {
    if (!isMessageEnvelope(event))
      throw new Error('Expected an event envelope');
    return puzzlePlayEventReducer.dispatch(next, undefined, event, () => {
      throw new Error('Unrecognized puzzle event');
    });
  }, state);
}

function started(state: RoomState = puzzlePlayInitialAttrs()): RoomState {
  return apply(
    state,
    StartPuzzlePlay({
      puzzleId: 'pile/solo-four',
      fen: 'pile:4:white',
      moves: 'take2 take2',
    }),
    'start'
  );
}

test('only a daily attempt carries the daily marker until cleared', () => {
  const initial = {
    ...puzzlePlayInitialAttrs(),
    ...GamesRoomAttr.screen(DAILY_PUZZLE_SCREEN),
  };
  const daily = started(initial);
  expect(PuzzlePlayAttr.daily.from(daily)).toBe(true);
  const retry = apply(daily, ResetPuzzlePlay({}), 'retry');
  expect(PuzzlePlayAttr.daily.from(retry)).toBe(true);
  const cleared = apply(retry, ClearPuzzlePlay({}), 'clear');
  expect(cleared).toEqual(initial);
  const feed = started({ ...cleared, ...GamesRoomAttr.screen('puzzle') });
  expect(PuzzlePlayAttr.daily.from(feed)).toBe(false);
  expect(PuzzlePlayAttr.daily.key in feed).toBe(false);
});

test('the shared room waits for both solo solver moves and records one clean solve', () => {
  let state = started();
  expect(PuzzlePlayAttr.solveIdx.from(state)).toBe(0);
  expect(PuzzlePlayAttr.displayPosition.from(state)).toBe('pile:4:white');
  state = apply(state, SubmitPuzzleMove({ uci: 'take2' }), 'first');
  expect(PuzzlePlayAttr.solveIdx.from(state)).toBe(1);
  expect(PuzzlePlayAttr.displayPosition.from(state)).toBe('pile:2:white');
  expect(PuzzlePlayAttr.status.from(state)).toBe('solving');
  state = apply(state, SubmitPuzzleMove({ uci: 'take2' }), 'last');
  expect(PuzzlePlayAttr.solveIdx.from(state)).toBe(2);
  expect(PuzzlePlayAttr.displayPosition.from(state)).toBe('pile:0:white');
  expect(PuzzlePlayAttr.status.from(state)).toBe('solved');
  expect(PuzzleResultAttr.outcome.from(state)).toBe('solved');
  expect(PuzzleResultAttr.score.from(state)).toBe(1000);
});

// regression: solo-puzzle-review-excludes-initial-position
test('the solo solver can review the supplied position after the first move', () => {
  const first = apply(started(), SubmitPuzzleMove({ uci: 'take2' }), 'first');
  const back = apply(first, StepBackPuzzlePlay({}), 'back');
  expect(PuzzlePlayAttr.solveIdx.from(back)).toBe(0);
  expect(PuzzlePlayAttr.displayPosition.from(back)).toBe('pile:4:white');
  expect(PuzzlePlayAttr.furthestSolveIdx.from(back)).toBe(1);
});

test('a retry after a solve is a new attempt on a fresh clock', () => {
  const first = apply(started(), SubmitPuzzleMove({ uci: 'take2' }), 'first');
  const solved = apply(first, SubmitPuzzleMove({ uci: 'take2' }), 'last', {
    ts: 5000,
  });
  expect(PuzzlePlayAttr.endedAtMs.from(solved)).toBe(5000);
  const again = apply(solved, ResetPuzzlePlay({}), 'again', { ts: 9000 });
  expect(PuzzlePlayAttr.status.from(again)).toBe('solving');
  expect(PuzzlePlayAttr.displayPosition.from(again)).toBe('pile:4:white');
  expect(PuzzlePlayAttr.startedAtMs.from(again)).toBe(9000);
  expect(PuzzlePlayAttr.endedAtMs.from(again)).toBeNull();
  expect(PuzzleResultAttr.outcome.from(again)).toBeNull();
  expect(PuzzleResultAttr.attempt.from(again)).not.toBe(
    PuzzleResultAttr.attempt.from(solved)
  );
});

test('starting over in the middle of an attempt keeps its clock', () => {
  const first = apply(started(), SubmitPuzzleMove({ uci: 'take2' }), 'first');
  const again = apply(first, ResetPuzzlePlay({}), 'again', { ts: 9000 });
  expect(PuzzlePlayAttr.solveIdx.from(again)).toBe(0);
  expect(PuzzlePlayAttr.startedAtMs.from(again)).toBe(1000);
  expect(PuzzleResultAttr.attempt.from(again)).toBe(
    PuzzleResultAttr.attempt.from(first)
  );
});

test('a puzzle no game recognizes stays unplayable when it is started over', () => {
  const unknown = apply(
    puzzlePlayInitialAttrs(),
    StartPuzzlePlay({ puzzleId: 'lost/one', fen: 'lost:1', moves: 'take2' }),
    'start'
  );
  expect(PuzzlePlayAttr.status.from(unknown)).toBe('invalid');
  const again = apply(unknown, ResetPuzzlePlay({}), 'again');
  expect(PuzzlePlayAttr.status.from(again)).toBe('invalid');
  expect(PuzzlePlayAttr.displayPosition.from(again)).toBeNull();
});

test('a puzzle solved while its moves waited on the device keeps the time it took', () => {
  const sent = (madeAt: number) => ({ ts: 300_000, madeAt });
  const begun = apply(
    puzzlePlayInitialAttrs(),
    StartPuzzlePlay({
      puzzleId: 'pile/solo-four',
      fen: 'pile:4:white',
      moves: 'take2 take2',
    }),
    'start',
    sent(10_000)
  );
  const move = SubmitPuzzleMove({ uci: 'take2' });
  const first = apply(begun, move, 'first', sent(30_000));
  const solved = apply(first, move, 'last', sent(52_000));
  expect(PuzzlePlayAttr.startedAtMs.from(solved)).toBe(10_000);
  expect(PuzzlePlayAttr.endedAtMs.from(solved)).toBe(52_000);
  const again = apply(solved, ResetPuzzlePlay({}), 'again', sent(60_000));
  expect(PuzzlePlayAttr.startedAtMs.from(again)).toBe(60_000);
  for (const [name, end] of [
    ['skipped', SkipPuzzlePlay({})],
    ['shown', ShowPuzzleSolution({})],
  ] as const)
    expect(
      PuzzlePlayAttr.endedAtMs.from(apply(begun, end, name, sent(41_000)))
    ).toBe(41_000);
});
