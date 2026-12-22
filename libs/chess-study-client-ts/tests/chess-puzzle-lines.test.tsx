import { describe, expect, test } from 'bun:test';
import { puzzleCommentary } from '@libs/chess-puzzle-shared-ts/puzzle-commentary';
import {
  puzzleIdea,
  type SolutionMove,
  tellBetterMove,
} from '@libs/chess-study-client-ts/chess-puzzle-lines';
import { i18n } from '@lingui/core';

i18n.loadAndActivate({ locale: 'en', messages: {} });

const MATE = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1';
const FORK = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';
const PAWNS = '4k3/pp6/8/8/8/8/PP6/4K3 w - - 0 1';

type Told = Parameters<typeof puzzleCommentary>[0];

function commentary(told: Pick<Told, 'puzzleId' | 'fen'> & Partial<Told>) {
  const line = puzzleCommentary({
    status: 'wrong',
    attemptFailed: true,
    solveIdx: 1,
    layoutKey: 0,
    wrongUci: null,
    hint: 'none',
    opponentReplying: false,
    viewingHistory: false,
    ...told,
  });
  if (line === null) throw new Error('the assistant said nothing');
  return line;
}

function afterMiss(solution: SolutionMove, wrongUci: string) {
  const line = commentary({
    puzzleId: 'miss',
    fen: solution.position,
    wrongUci,
  });
  return tellBetterMove(line, solution);
}

describe('the idea before the first hint', () => {
  test.each([
    [MATE, 'a1a8', 'a8'],
    [FORK, 'b5c7', 'c7'],
    [PAWNS, 'a2a3', 'a3'],
  ])('says what to look for in %s and never where', (position, action, to) => {
    const idea = puzzleIdea({ position, action }) ?? '';
    expect(idea.length).toBeGreaterThan(0);
    for (const square of [action.slice(0, 2), to])
      expect(idea).not.toContain(square);
  });

  test('comes from the position: a mate, a double attack, a quiet move', () => {
    expect(puzzleIdea({ position: MATE, action: 'a1a8' })).toContain(
      'Checkmate'
    );
    expect(puzzleIdea({ position: FORK, action: 'b5c7' })).toContain(
      'two things at once'
    );
  });

  test('is not made up for a move that cannot be played', () => {
    expect(puzzleIdea({ position: MATE, action: 'a1b8' })).toBeNull();
  });
});

describe('after a miss', () => {
  // regression: puzzle-miss-never-named-the-better-move
  test('the better move is named, with its reason and the free second try', () => {
    const { text } = afterMiss(
      { position: FORK, action: 'b5c7', continues: false },
      'e1d1'
    );
    expect(text).toBe(
      'Nc7+ was better. It attacks the king and the rook at once. Another try is unrated.'
    );
  });

  test('what the miss gave away is said before the better move, never about it', () => {
    const { text } = afterMiss(
      { position: FORK, action: 'b5c7', continues: true },
      'b5a3'
    );
    expect(text).toStartWith('That hangs your knight on a3');
    expect(text).toEndWith('Nc7+ was better. Another try is unrated.');
    expect(text.length).toBeLessThanOrEqual(130);
  });

  test('a mate that was missed is named as the mate', () => {
    const { text } = afterMiss(
      { position: MATE, action: 'a1a8', continues: false },
      'a1a7'
    );
    expect(text).toContain('Ra8# was better.');
    expect(text).toContain('checkmate');
  });

  test('a line about anything but a miss is left alone', () => {
    const solved = commentary({
      puzzleId: 'done',
      fen: 'R5k1/5ppp/8/8/8/8/8/6K1 b - - 1 1',
      status: 'solved',
      attemptFailed: false,
      solveIdx: 2,
    });
    expect(
      tellBetterMove(solved, {
        position: MATE,
        action: 'a1a8',
        continues: false,
      })
    ).toBe(solved);
  });
});
