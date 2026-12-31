import { expect, setDefaultTimeout, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { suggestChessMove } from '@product/chess-companion-shared/companion-suggestion';
import { planFor } from '@product/chess-companion-shared/game-plan';
import {
  ChessGameReviewer,
  type ChessReviewMove,
} from '@product/chess-companion-shared/game-review';
import { faultsOf, meritsOf } from '@product/chess-companion-shared/move-facts';
import { moveCount } from '@product/chess-companion-shared/position-reading';
import { threatTo } from '@product/chess-companion-shared/threats';
import { line960, start960 } from '@product/chess-rules-shared/chess960';
import {
  chess960Fen,
  chess960Initial,
  withStart,
} from '@product/chess-rules-shared/chess960-position';

setDefaultTimeout(60_000);

const ONLY_CASTLE = 'k7/8/b7/8/4n3/7p/7P/6KR w H - 0 40 960:0';
const CASTLE_NEXT =
  'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w HAha - 0 9 960:518';

function played(start: number, actions: readonly string[]): ChessReviewMove[] {
  let before = chess960Initial(start);
  return actions.map((uci) => {
    const line = present(line960(chess960Fen(before), [uci]), uci);
    const after = withStart(line.fen, start);
    const move = { uci, san: line.moves[0]?.san ?? '', before, after };
    before = after;
    return move;
  });
}

test('a hint can be to castle when nothing else is legal', () => {
  expect(moveCount(ONLY_CASTLE)).toBe(1);
  expect(suggestChessMove(ONLY_CASTLE)).toMatchObject({
    uci: 'g1h1',
    san: 'O-O',
    piece: 'k',
    from: 'g1',
    movable: ['g1'],
    merits: [{ kind: 'castles' }],
  });
});

test('no hint is offered once the only castle is lost and the game is drawn', () => {
  expect(suggestChessMove(ONLY_CASTLE.replace(' H ', ' - '))).toBeNull();
});

test('castling is told as castling on either wing, with its check', () => {
  const facts = (uci: string, before = CASTLE_NEXT) =>
    meritsOf({ before, uci }).map(({ kind }) => kind);
  expect(facts('e1h1')).toEqual(['castles']);
  expect(facts('e1a1')).toEqual(['castles']);
  expect(facts('e1g1')).toEqual([]);
  expect(facts('e1h1', '5k2/8/8/8/8/8/8/4K2R w H - 0 40 960:518')).toEqual([
    'castles',
    'checks',
  ]);
});

test('a king step gives up castling, and castling does not', () => {
  const kinds = (uci: string) => {
    const after = present(line960(chess960Fen(CASTLE_NEXT), [uci]), uci).fen;
    return faultsOf({
      before: CASTLE_NEXT,
      after: withStart(after, 518),
      uci,
      best: '',
      reply: '',
      mateBefore: null,
      mateAfter: null,
    }).map(({ kind }) => kind);
  };
  expect(kinds('e1d1')).toEqual(['gives up castling']);
  expect(kinds('e1h1')).toEqual([]);
});

test('the plan knows where this game began: knights and bishops still at home are to develop', () => {
  const start = 0;
  expect(start960(start)).toStartWith('bbqnnrkr/');
  expect(planFor(chess960Initial(start), 'w')).toEqual({ kind: 'develop' });
  const [, , last] = played(start, ['d2d4', 'd7d5', 'c1f4']);
  const queenOut = present(last, 'the queen move').after;
  expect(planFor(queenOut, 'w')).toEqual({ kind: 'support queen' });
  expect(planFor(queenOut, 'b')).toEqual({ kind: 'develop' });
});

test('a review names no standard opening and grades a castle like any move', () => {
  const moves = played(
    518,
    'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 e1h1 g8f6 d2d3'.split(' ')
  );
  expect(moves.map(({ san }) => san).join(' ')).toBe(
    'e4 e5 Nf3 Nc6 Bc4 Bc5 O-O Nf6 d3'
  );
  const reviewer = new ChessGameReviewer(moves, { nodes: 2000 });
  const verdicts = moves.map(() => present(reviewer.next(), 'a verdict'));
  expect(verdicts.map(({ opening }) => opening)).toEqual(moves.map(() => null));
  expect(verdicts.map(({ eco }) => eco)).toEqual(moves.map(() => undefined));
  expect(verdicts.some(({ grade }) => grade === 'book')).toBe(false);
  expect(verdicts[6]?.merits).toContainEqual({ kind: 'castles' });
  expect(verdicts[6]?.grade).not.toBe('blunder');
});

test('every reading of a start answers for a spread of the 960', () => {
  for (let start = 0; start < 960; start += 37) {
    const position = chess960Initial(start);
    expect(moveCount(position), String(start)).toBeGreaterThanOrEqual(18);
    expect(threatTo(position), String(start)).toBeNull();
    expect(planFor(position, 'b').kind, String(start)).toBe('develop');
  }
});
