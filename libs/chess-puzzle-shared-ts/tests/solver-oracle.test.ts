import { expect, test } from 'bun:test';
import { chessPuzzles } from '@libs/chess-puzzle-shared-ts/chess-puzzles';
import { chessRules } from '@libs/chess-rules-shared-ts/chess-rules';
import {
  derivePuzzleCompletion,
  type PuzzleCompletionInput,
} from '@libs/game-puzzle-shared-ts/completion';
import { present } from '@pkgs/assert-root-shared-ts/present';

const position = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const line = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
const puzzle = {
  id: 'fools-mate',
  position,
  line,
  rating: 1250,
  ratingDeviation: 70,
  plays: 100,
  themes: ['mate'],
  popularity: 95,
};

test('Fool’s Mate replays the setup and forced reply, then ends with no further action', () => {
  const expected = [
    'rnbqkbnr/pppppppp/8/8/8/5P2/PPPPP1PP/RNBQKBNR b KQkq - 0 1',
    'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2',
    'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2',
    'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3',
  ];
  expect(chessPuzzles.content.validate(puzzle)).toEqual({ ok: true });
  let board = position;
  for (const [idx, action] of line.entries()) {
    const move = present(chessRules.play(board, action, '', []), 'legal ply');
    expect(move.position).toBe(present(expected[idx], 'expected ply'));
    expect(move.winner).toBe(idx === 3 ? 'black' : null);
    board = move.position;
  }
  expect(chessRules.play(board, 'e1f2', '', [])).toBeNull();
  expect(
    chessPuzzles.content.validate({
      ...puzzle,
      line: [...line, 'e1f2', 'h4h2'],
    })
  ).toMatchObject({ ok: false, reason: 'illegalMove' });
});

function opening(rank: string, one: string, two: string, home: string) {
  const pawns = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].flatMap((file) => [
    file + rank + file + one,
    file + rank + file + two,
  ]);
  return [
    ...pawns,
    ...['ba', 'bc', 'gf', 'gh'].map(
      (pair) => pair.charAt(0) + home + pair.charAt(1) + one
    ),
  ];
}

test('all 400 opening move pairs import while consecutive turns by one side are rejected', () => {
  const black = opening('7', '6', '5', '8');
  for (const setup of opening('2', '3', '4', '1')) {
    for (const reply of black) {
      expect(
        chessPuzzles.content.validate({ ...puzzle, line: [setup, reply] })
      ).toEqual({ ok: true });
    }
    expect(
      chessPuzzles.content.validate({ ...puzzle, line: [setup, 'g1f3'] })
    ).toMatchObject({ ok: false, reason: 'illegalMove' });
  }
});

type Kind = PuzzleCompletionInput['interactions'][number]['kind'];
function completion(kinds: readonly Kind[]) {
  const interactions = kinds.map((kind, index) => ({
    puzzleId: puzzle.id,
    puzzleRating: puzzle.rating,
    kind,
    at: new Date(index * 1000).toISOString(),
    correct: null,
    uci: null,
    solveIdx: kind === 'solved' ? 4 : 1,
  }));
  return derivePuzzleCompletion({
    interactions,
    allInteractions: interactions,
    puzzleId: puzzle.id,
    profileRating: 1512,
    ratingEvents: [
      {
        puzzleId: puzzle.id,
        puzzleRating: puzzle.rating,
        outcome: 'solved',
        scorePermille: 1000,
        ratingBefore: 1500,
        ratingAfter: 1512,
        ratingDeviationBefore: 100,
        ratingDeviationAfter: 95,
        at: new Date(1000).toISOString(),
      },
    ],
  });
}

test('a rated mate pays once and a replay or hints reduce the stars', () => {
  expect(completion(['started'])).toBeNull();
  expect(completion(['started', 'solved'])).toMatchObject({
    rated: true,
    delta: 12,
    stars: 3,
  });
  expect(completion(['started', 'solved', 'started', 'solved'])).toMatchObject({
    rated: false,
    delta: 0,
    stars: 2,
    ratingBefore: 1512,
    ratingAfter: 1512,
  });
  expect(
    completion(['started', 'solved', 'started', 'used-hint', 'solved'])
  ).toMatchObject({ rated: false, delta: 0, stars: 1 });
  expect(
    completion(['started', 'solved', 'started', 'failed', 'solved'])
  ).toMatchObject({ outcome: 'failed', delta: 0, stars: undefined });
});
