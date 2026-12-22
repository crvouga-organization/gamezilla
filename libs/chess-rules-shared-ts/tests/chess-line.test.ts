import { expect, spyOn, test } from 'bun:test';
import { chessRules } from '@libs/chess-rules-shared-ts/chess-rules';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { Chess } from 'chess.js';

const CASTLES =
  'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d2d3 f8c5 c2c3 d7d6 b1d2 a7a6 a2a4 c8g4 h2h3 g4h5 e1g1 e8g8';
const EN_PASSANT = 'e2e4 a7a6 e4e5 d7d5 e5d6';
const MATE = 'f2f3 e7e5 g2g4 d8h4';
const PROMOTIONS = 'a2a4 h7h5 a4a5 h5h4 a5a6 h4h3 a6b7 h3g2 b7a8n g2h1q';

function checkLine(line: string, usePgn: boolean) {
  const board = new Chess();
  const actions: string[] = [];
  const snapshots = [board.fen()];
  for (const action of line.split(' ')) {
    const history = usePgn && actions.length > 0 ? board.pgn() : '';
    const played = present(
      chessRules.play(board.fen(), action, history, usePgn ? [] : actions),
      action
    );
    const move = board.move(action);
    actions.push(action);
    snapshots.push(board.fen());
    expect(played.position).toBe(board.fen());
    expect(played.history).toBe(board.pgn());
    expect(played.label).toBe(move.san);
    expect(played.reason).toBe(board.isCheckmate() ? 'checkmate' : null);
    const records = board.history({ verbose: true }).map((m) => ({
      action: m.lan,
      label: m.san,
      before: m.before,
      after: m.after,
    }));
    expect(chessRules.moves(played.position, '', actions)).toEqual(records);
    expect(chessRules.moves(played.position, played.history, [])).toEqual(
      records
    );
  }
  for (const [ply, fen] of snapshots.entries())
    expect(chessRules.replay(actions, ply)).toBe(fen);
}

test.each([CASTLES, EN_PASSANT, MATE, PROMOTIONS])(
  'session and matched play agree with chess.js throughout %s',
  (line) => {
    checkLine(line, false);
    checkLine(line, true);
  }
);

const REPEATED = 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1'.split(' ');
const TRANSPOSED = 'g1f3 g8f6 b1c3 b8c6 c3b1 c6b8 f3g1'.split(' ');

function reach(actions: readonly string[]) {
  const board = new Chess();
  for (const action of actions) board.move(action);
  return board;
}

test('resuming a standard match never needs the general PGN parser across later turns and replays', () => {
  const actions = ['d2d4', 'g8f6', 'c2c4', 'e7e6'];
  const board = reach(actions);
  const loads = spyOn(Chess.prototype, 'loadPgn');
  try {
    for (const action of ['b1c3', 'f8b4', 'e2e3', 'e8g8']) {
      const next = chessRules.play(board.fen(), action, board.pgn(), []);
      board.move(action);
      actions.push(action);
      expect(next?.history).toBe(board.pgn());
      expect(next?.position).toBe(board.fen());
      expect(chessRules.replay(actions, actions.length)).toBe(board.fen());
      expect(chessRules.moves(board.fen(), board.pgn(), [])).toHaveLength(
        actions.length
      );
    }
    expect(loads.mock.calls).toHaveLength(0);
  } finally {
    loads.mockRestore();
  }
});

test.each([
  '[Event "Final"]\n\n1. e4 e5 *',
  '1. e4 e5 {A comment} *',
  '1. e4 e5 (1... c5) *',
  '[Result "1-0"]\n\n1. e4 e5 1-0',
  '[SetUp "1"]\n[FEN "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/1NBQKBNR w Kkq - 0 1"]\n\n1. e4 e5 *',
])(
  'imported PGN follows chess.js without changing standard replay: %s',
  (history) => {
    const board = new Chess();
    board.loadPgn(history);
    const actions = ['e2e4', 'e7e5'];
    let pgn: string = history;
    for (const action of ['g1f3', 'b8c6']) {
      const next = present(
        chessRules.play(board.fen(), action, pgn, []),
        action
      );
      board.move(action);
      actions.push(action);
      expect(next.position).toBe(board.fen());
      expect(next.history).toBe(board.pgn());
      pgn = next.history;
    }
    const standard = reach(actions);
    expect(chessRules.replay(actions, actions.length)).toBe(standard.fen());
    const next = chessRules.play(standard.fen(), 'f1b5', '', actions);
    standard.move('f1b5');
    expect(next?.history).toBe(standard.pgn());
  }
);

test('equal positions retain the correct repetition counts for each history', () => {
  const board = reach(REPEATED);
  const other = reach(TRANSPOSED);
  const fen = board.fen();
  expect(other.fen()).toBe(fen);
  expect(chessRules.replay(TRANSPOSED, TRANSPOSED.length)).toBe(fen);
  expect(chessRules.play(fen, 'f6g8', '', REPEATED)?.reason).toBe('repetition');
  expect(chessRules.replay(REPEATED, REPEATED.length)).toBe(fen);
  expect(chessRules.play(fen, 'f6g8', '', TRANSPOSED)?.winner).toBeNull();
  const prefix = REPEATED.slice(0, -1);
  expect(
    chessRules.play(reach(prefix).fen(), 'f3g1', '', prefix)?.history
  ).toBe(board.pgn());
  expect(chessRules.play(fen, 'f6g8', other.pgn(), [])?.winner).toBeNull();
  expect(chessRules.play(fen, 'f6g8', board.pgn(), [])?.reason).toBe(
    'repetition'
  );
});

test('refused and alternate continuations cannot advance a retained position', () => {
  const initial = chessRules.initial();
  const e4 = present(chessRules.play(initial, 'e2e4', '', []), 'e4');
  expect(chessRules.play(e4.position, 'e7e5q', '', ['e2e4'])).toBeNull();
  expect(chessRules.play(e4.position, 'e7e5', '', ['e2e4'])?.history).toBe(
    reach(['e2e4', 'e7e5']).pgn()
  );
  expect(chessRules.play(e4.position, 'c7c5', e4.history, [])?.history).toBe(
    reach(['e2e4', 'c7c5']).pgn()
  );
});

test('imported PGN keeps custom headers and comments for identical positions', () => {
  const board = reach(['e2e4']);
  board.setHeader('Event', 'Final');
  board.setComment('First move');
  const e4 = present(
    chessRules.play(chessRules.initial(), 'e2e4', '', []),
    'e4'
  );
  const played = chessRules.play(e4.position, 'c7c5', board.pgn(), []);
  board.move('c7c5');
  expect(played?.history).toBe(board.pgn());
});

test('a black-to-move setup preserves both clocks and stops at fifty moves', () => {
  const board = new Chess('4k3/8/8/8/8/8/R7/4K3 b - - 98 44');
  const black = present(chessRules.play(board.fen(), 'e8e7', '', []), 'Ke7');
  board.move('e8e7');
  expect(black.history).toBe(board.pgn());
  const white = present(
    chessRules.play(black.position, 'a2a3', black.history, []),
    'Ra3'
  );
  board.move('a2a3');
  expect(white.position).toBe(board.fen());
  expect(white.history).toBe(board.pgn());
  expect(white.reason).toBe('fifty moves');
  expect(white.winner).toBe('draw');
  expect(chessRules.play(white.position, 'e7e6', white.history, [])).toBeNull();
});

test('editing a returned move or the input list cannot change later replays', () => {
  const actions = ['e2e4'];
  const { position } = present(
    chessRules.play(reach(actions).fen(), 'e7e5', '', actions),
    'e5'
  );
  actions.push('e7e5');
  const records = chessRules.moves(position, '', actions);
  Object.assign(present(records[1], 'e5'), { label: 'wrong', after: 'wrong' });
  actions[1] = 'c7c5';
  expect(chessRules.replay(actions, 2)).toBe(reach(actions).fen());
  actions[1] = 'e7e5';
  expect(chessRules.replay(actions, 2)).toBe(position);
  expect(chessRules.moves(position, '', actions)[1]?.label).toBe('e5');
});
