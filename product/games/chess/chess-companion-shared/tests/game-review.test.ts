import { expect, test } from 'bun:test';
import { suggestChessMove } from '@product/chess-companion-shared/companion-suggestion';
import {
  ChessGameReviewer,
  type ChessVerdict,
  moveAccuracy,
  verifiedMateLine,
} from '@product/chess-companion-shared/game-review';
import {
  faultsOf,
  gainfulCapture,
} from '@product/chess-companion-shared/move-facts';
import { ecoAt, openingName } from '@product/chess-companion-shared/openings';
import { Chess } from 'chess.js';

const SHORT_SEARCH = { nodes: 2000 };

function review(
  pgn: string,
  search: { readonly nodes?: number } = {}
): ReadonlyMap<string, ChessVerdict> {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const moves = chess.history({ verbose: true }).map((move) => ({
    uci: move.lan,
    san: move.san,
    before: move.before,
    after: move.after,
  }));
  const reviewer = new ChessGameReviewer(moves, search);
  expect(reviewer.total).toBe(moves.length);
  const verdicts = new Map<string, ChessVerdict>();
  for (const move of moves) {
    const verdict = reviewer.next();
    if (verdict !== null) verdicts.set(`${verdict.side} ${move.san}`, verdict);
  }
  expect(reviewer.next()).toBeNull();
  return verdicts;
}

test('a capture on the last destination is a recapture only after an exchange', () => {
  const quiet = review('1. e4 b5 2. Bxb5');
  expect(quiet.get('white Bxb5')?.retakes).toBe(false);
  const exchange = review('1. e4 d5 2. exd5 Qxd5');
  expect(exchange.get('black Qxd5')?.retakes).toBe(true);
  expect(exchange.get('white exd5')?.retakes).toBe(false);
});

test("walking into Scholar's mate is the blunder, and the mate is the best move", () => {
  const verdicts = review('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#');
  expect(verdicts.get('white e4')?.grade).toBe('book');
  const blunder = verdicts.get('black Nf6');
  expect(blunder?.grade).toBe('blunder');
  expect(blunder?.faults[0]).toEqual({ kind: 'allowed mate', moves: 1 });
  expect(blunder?.score).toBe('M1');
  expect(blunder?.mateLine).toBe('4. Qxf7#');
  const mate = verdicts.get('white Qxf7#');
  expect(mate?.grade).toBe('best');
  expect(mate?.merits[0]).toEqual({ kind: 'mates' });
  expect(mate?.better).toBeNull();
  expect(mate?.mateLine).toBeUndefined();
});

test('an allowed mate can be replayed even if the actual game stops at the blunder', () => {
  const reviewMoves = review(
    '1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5 Bxd1'
  );
  const blunder = reviewMoves.get('black Bxd1');
  expect(blunder?.faults[0]).toEqual({ kind: 'allowed mate', moves: 2 });
  expect(blunder?.mateLine).toBe('6. Bxf7+ Ke7 7. Nd5#');
  expect(reviewMoves.get('white Nxe5')?.mateLine).toBeUndefined();
});

test('a missed mating line starts before the move, with Black to play', () => {
  const slipped = review('1. f3 e5 2. g4 Nc6');
  expect(slipped.get('black Nc6')?.faults[0]).toEqual({
    kind: 'missed mate',
    moves: 1,
  });
  expect(slipped.get('black Nc6')?.mateLine).toBe('2... Qh4#');
});

test('a sample requires the full legal continuation and checkmate at the advertised distance', () => {
  const board = new Chess();
  board.loadPgn('1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5 Bxd1');
  const fen = board.fen();
  expect(verifiedMateLine(fen, ['c4f7'], 2)).toBeUndefined();
  expect(verifiedMateLine(fen, ['c4f7', 'e8e7', 'c3a4'], 2)).toBeUndefined();
  expect(verifiedMateLine(fen, ['c4f7', 'e8e6', 'c3d5'], 2)).toBeUndefined();
  expect(verifiedMateLine(fen, ['c4f7', 'e8e7', 'c3d5'], 2)).toBe(
    '6. Bxf7+ Ke7 7. Nd5#'
  );
});

test('a Chess960 mating example validates castling using the rook square', () => {
  const fen = '4rkr1/4p1p1/8/8/8/8/8/4K2R w H - 0 40 960:518';
  expect(verifiedMateLine(fen, ['e1h1'], 1)).toBe('40. O-O#');
  expect(verifiedMateLine(fen, ['e1g1'], 1)).toBeUndefined();
});

test('a queen thrown away is named before the pawn that was free', () => {
  const chess = new Chess();
  chess.loadPgn('1. e4 g5 2. Qh5 a6');
  const before = chess.fen();
  chess.move('Qxh7');
  const faults = faultsOf({
    before,
    after: chess.fen(),
    uci: 'h5h7',
    best: 'h5g5',
    reply: 'h8h7',
    mateBefore: null,
    mateAfter: null,
  });
  expect(faults.map((fault) => fault.kind)).toEqual([
    'loses piece',
    'missed capture',
  ]);
});

test('a guarded queen a pawn could have taken is the chance that was missed', () => {
  const chess = new Chess();
  chess.loadPgn('1. e4 d5 2. Nf3 Qd7 3. d4 Qf5');
  const before = chess.fen();
  chess.move('Qd3');
  const faults = faultsOf({
    before,
    after: chess.fen(),
    uci: 'd1d3',
    best: 'e4f5',
    reply: 'f5e4',
    mateBefore: null,
    mateAfter: null,
  });
  expect(faults[0]).toEqual({
    kind: 'missed capture',
    piece: 'q',
    square: 'f5',
    unguarded: false,
  });
});

test('leaving a queen where a pawn takes it names the piece and the square', () => {
  const verdicts = review('1. e4 e5 2. Qh5 Nc6 3. Qg6 hxg6');
  const loss = verdicts.get('white Qg6');
  expect(loss?.grade).toBe('blunder');
  expect(loss?.faults).toContainEqual(
    expect.objectContaining({ kind: 'loses piece', piece: 'q', square: 'g6' })
  );
  expect(loss?.better).not.toBeNull();
  expect(verdicts.get('black hxg6')?.merits).toContainEqual(
    expect.objectContaining({ kind: 'wins piece', piece: 'q' })
  );
});

test('a capture that loses as much as it wins is not called a gain', () => {
  const defended =
    'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  expect(gainfulCapture(defended, 'e4d5')).toBeNull();
});

test('a review may start part-way and still know the opening so far', () => {
  const chess = new Chess();
  chess.loadPgn('1. e4 e5 2. Nf3 Nc6 3. Bb5');
  const moves = chess.history({ verbose: true }).map((move) => ({
    uci: move.lan,
    san: move.san,
    before: move.before,
    after: move.after,
  }));
  const reviewer = new ChessGameReviewer(moves, { from: 4, nodes: 2000 });
  expect(reviewer.total).toBe(1);
  expect(reviewer.next()).toMatchObject({
    grade: 'book',
    opening: 'Ruy Lopez',
  });
  expect(reviewer.next()).toBeNull();
});

test('a suggestion names the piece to move and what the move gains', () => {
  const mate = suggestChessMove('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1');
  expect(mate).toMatchObject({ san: 'Rd8#', piece: 'r', from: 'd1', mate: 1 });
  expect(suggestChessMove('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')).toBeNull();
});

test('accuracy falls as winning chances are given away, from 100 to 0', () => {
  expect(moveAccuracy(0)).toBe(100);
  expect(moveAccuracy(0.1)).toBeLessThan(moveAccuracy(0.05));
  expect(moveAccuracy(1)).toBe(0);
});

test('an opening is named once the game has followed it', () => {
  expect(openingName(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'])).toBe('Ruy Lopez');
  expect(openingName(['e4', 'e5'])).toBeNull();
  expect(openingName(['d4', 'Nf6', 'c4', 'g6'])).toBeNull();
  expect(openingName(['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7'])).toBe(
    "King's Indian Defense"
  );
  expect(openingName(['e4', 'c5', 'Nf3'])).toBe('Sicilian Defense');
  expect(openingName(['a3', 'a6', 'h3', 'h6'])).toBeNull();
});

test('thinking in slices reaches the verdict it would have reached at once', () => {
  const chess = new Chess();
  chess.loadPgn('1. e4 e5 2. Qh5 Nc6 3. Qg6 hxg6');
  const moves = chess.history({ verbose: true }).map((move) => ({
    uci: move.lan,
    san: move.san,
    before: move.before,
    after: move.after,
  }));
  const lastTwo = { from: moves.length - 2 };
  const whole = new ChessGameReviewer(moves, lastTwo);
  const sliced = new ChessGameReviewer(moves, lastTwo);
  let slices = 0;
  for (let move = 0; move < whole.total; move += 1) {
    for (let step = 0; step < 1000 && !sliced.think(); step += 1) slices += 1;
    expect(sliced.next()).toEqual(whole.next());
  }
  expect(slices).toBeGreaterThan(whole.total * 2);
  expect(sliced.think()).toBe(true);
  expect(sliced.next()).toBeNull();
}, 15_000);

test('review recognizes the Italian Game after a bishop-first transposition', () => {
  const direct = review('1. e4 e5 2. Nf3 Nc6 3. Bc4', SHORT_SEARCH);
  const transposed = review('1. e4 e5 2. Bc4 Nc6 3. Nf3', SHORT_SEARCH);
  for (const result of [direct.get('white Bc4'), transposed.get('white Nf3')]) {
    expect(result).toMatchObject({
      eco: 'C50',
      opening: 'Italian Game',
      grade: 'book',
    });
  }
});

test('opening positions ignore move counters but preserve turn and castling rights', () => {
  const board = new Chess();
  board.loadPgn('1. e4 e5 2. Nf3 d6');
  const key = board.fen().split(' ', 4).join(' ');
  expect(ecoAt(key + ' 12 9')).toEqual({
    code: 'C41',
    name: 'Philidor Defense',
  });
  expect(ecoAt(key.replace('KQkq', 'KQ'))).toBeNull();
  expect(ecoAt(key.replace(' w ', ' b '))).toBeNull();
});

test('the opening index covers all ECO codes and every indexed position has a unique name and code pair at lookup', async () => {
  const rows = (await import('../src/lichess-openings.json')).default;
  const codes = new Set<string>();
  const positions = new Set<string>();
  for (const row of rows) {
    const [code, fen, name] = row.split('|');
    if (!code || !fen || !name) throw new Error('Malformed opening');
    codes.add(code);
    positions.add(fen);
    expect(ecoAt(fen + ' 0 1')).toEqual({ code, name });
  }
  expect(positions.size).toBe(3865);
  expect(codes.size).toBe(500);
});
