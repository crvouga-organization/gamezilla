import { expect, test } from 'bun:test';
import { parseFen } from '@product/chess-rules-shared/fen';
import { applyUci, legalMoves } from '@product/chess-rules-shared/moves';

test('castling rights without a rook on the home square are rejected', () => {
  const fen = 'r3k2r/8/8/8/8/8/8/R3K3 w KQkq - 0 1';
  expect(parseFen(fen).ok).toBe(false);
  expect(legalMoves(fen).map((move) => move.uci)).not.toContain('e1g1');
  expect(applyUci(fen, 'e1g1')).toMatchObject({ ok: false });
});

test('castling rights with the king away from home are rejected', () => {
  const fen = '4k3/8/8/8/8/8/4K3/R6R w KQkq - 0 1';
  expect(parseFen(fen).ok).toBe(false);
  expect(legalMoves(fen).map((move) => move.uci)).not.toContain('e2g2');
});

test('en passant without a double-pushed pawn is rejected', () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1';
  expect(parseFen(fen).ok).toBe(false);
});

test('counters above the safe-integer range are rejected', () => {
  const fen =
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 99999999999999999999 1';
  expect(parseFen(fen).ok).toBe(false);
});

test('a genuine castling position still parses and castles', () => {
  const fen = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1';
  expect(parseFen(fen).ok).toBe(true);
  expect(legalMoves(fen).map((move) => move.uci)).toContain('e1g1');
});
