import { expect, test } from 'bun:test';
import { syncInteractionForRoomStatus } from '@product/game-puzzle-shared/interaction-status-sync';
import { PUZZLE_PLAY_STATUS } from '@product/game-puzzle-shared/play-attr';

type Change = Parameters<typeof syncInteractionForRoomStatus>[0];

function recordedAfter(change: Partial<Change>): readonly unknown[] {
  const recorded: unknown[] = [];
  syncInteractionForRoomStatus({
    prev: PUZZLE_PLAY_STATUS.solving,
    status: PUZZLE_PLAY_STATUS.wrong,
    myId: 'alice',
    solveIdx: 3,
    prevSolveIdx: 2,
    lastUci: 'e2e4',
    appendInteraction: (kind, extra) => recorded.push({ kind, ...extra }),
    ...change,
  });
  return recorded;
}

test('a wrong move is recorded at the step it was played', () => {
  expect(recordedAfter({})).toEqual([
    { kind: 'moved', uci: 'e2e4', correct: false, solveIdx: 2 },
  ]);
  expect(recordedAfter({ prevSolveIdx: null })).toEqual([
    { kind: 'moved', uci: 'e2e4', correct: false, solveIdx: 3 },
  ]);
});

test('a correct move is left to the result of the puzzle', () => {
  const { solving, solved } = PUZZLE_PLAY_STATUS;
  expect(recordedAfter({ status: solving })).toEqual([]);
  expect(recordedAfter({ status: solved })).toEqual([]);
});

test('nothing is recorded without a move, a player or a puzzle in play', () => {
  expect(recordedAfter({ lastUci: null })).toEqual([]);
  expect(recordedAfter({ myId: '' })).toEqual([]);
  expect(recordedAfter({ status: 'loading' })).toEqual([]);
  expect(recordedAfter({ prev: PUZZLE_PLAY_STATUS.wrong })).toEqual([]);
  expect(recordedAfter({ prev: null })).toEqual([]);
});
