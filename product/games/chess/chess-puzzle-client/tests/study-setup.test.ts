import { expect, test } from 'bun:test';
import { START_FEN } from '@product/chess-rules-shared/fen';
import {
  availableEnPassant,
  availableRights,
  placePiece,
  setupFen,
  setupFromFen,
  setupProblem,
} from '../src/study-editor';

const castles = setupFromFen('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 19 32');
const pushed = setupFromFen('4k3/8/8/8/4P3/8/8/4K3 b - e3 0 12');

test('all six FEN fields round-trip and unfinished drafts remain printable', () => {
  expect(setupFen(setupFromFen(START_FEN))).toBe(START_FEN);
  expect(setupFen(castles)).toBe('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 19 32');
  expect(setupFen(pushed)).toBe('4k3/8/8/8/4P3/8/8/4K3 b - e3 0 12');
  const draft = placePiece(pushed, 'e1', '');
  expect(setupFen(draft)).toBe('4k3/8/8/8/4P3/8/8/8 b - - 0 12');
  expect(setupProblem(draft)).toBe('kings');
  expect(setupProblem(placePiece(draft, 'a1', 'K'))).toBeNull();
});

test('painting a king moves just that king and clears its rights and clock', () => {
  const white = placePiece(castles, 'c2', 'K');
  expect(setupFen(white)).toBe('r3k2r/8/8/8/8/8/2K5/R6R b kq - 0 32');
  const black = placePiece(white, 'g7', 'k');
  expect(setupFen(black)).toBe('r6r/6k1/8/8/8/8/2K5/R6R b - - 0 32');
  expect(availableRights(black)).toBe('');
  expect(setupFen(castles)).toBe('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 19 32');
});

test('only actual edits reset en passant and the halfmove clock', () => {
  expect(placePiece(pushed, 'e4', 'P')).toBe(pushed);
  expect(placePiece(pushed, 'a8', '')).toBe(pushed);
  expect(placePiece(castles, 'e8', 'k')).toBe(castles);
  expect(placePiece(pushed, 'h8', 'n').ep).toBe('-');
  expect(placePiece(castles, 'd6', 'B').halfmove).toBe(0);
});

test('restoring a home rook makes rights selectable without granting them', () => {
  expect(availableRights(setupFromFen(START_FEN))).toBe('KQkq');
  const edited = placePiece(placePiece(castles, 'h1', ''), 'a8', 'R');
  expect(edited.castling).toBe('Qk');
  expect(availableRights(edited)).toBe('Qk');
  const restored = placePiece(edited, 'a8', 'r');
  expect(availableRights(restored)).toBe('Qkq');
  expect(restored.castling).toBe('Qk');
  expect(setupProblem({ ...restored, castling: 'K' })).toBe('rights');
  expect(setupProblem({ ...castles, castling: 'KK' })).toBe('rights');
});

test('en passant needs a double push with empty origin and target, even without a capturer', () => {
  expect(availableEnPassant(pushed)).toEqual(['e3']);
  expect(availableEnPassant({ ...pushed, ep: '-', halfmove: 6 })).toEqual([
    'e3',
  ]);
  expect(setupProblem(pushed)).toBeNull();
  expect(setupProblem({ ...pushed, halfmove: 1 })).toBe('en-passant');
  expect(setupProblem({ ...pushed, turn: 'w' })).toBe('en-passant');
  const pawns = setupFromFen('4k3/8/8/p2p3p/1P6/8/8/4K3 w - - 0 12');
  expect(availableEnPassant(pawns)).toEqual(['a6', 'd6', 'h6']);
  expect(availableEnPassant({ ...pawns, turn: 'b' })).toEqual(['b3']);
  const blocked = placePiece(placePiece(pawns, 'a7', 'n'), 'd6', 'B');
  expect(availableEnPassant(blocked)).toEqual(['h6']);
  expect(setupProblem({ ...blocked, ep: 'd6' })).toBe('en-passant');
});

test('king count and pawns on either back rank have specific diagnostics', () => {
  expect(setupProblem({ ...pushed, placement: '4k3/8/8/8/8/8/8/K3K3' })).toBe(
    'kings'
  );
  expect(setupProblem(placePiece(pushed, 'a8', 'P'))).toBe('pawn');
  expect(setupProblem(placePiece(pushed, 'h1', 'p'))).toBe('pawn');
});

test('the final position check rejects impossible material, checks and counters', () => {
  const start = setupFromFen(START_FEN);
  expect(setupProblem(placePiece(start, 'd4', 'Q'))).toBe('position');
  const check = placePiece(castles, 'e7', 'R');
  expect(setupProblem(check)).toBeNull();
  expect(setupProblem({ ...check, turn: 'w' })).toBe('position');
  expect(setupProblem({ ...start, fullmove: 0 })).toBe('position');
  expect(setupProblem({ ...start, halfmove: -1 })).toBe('position');
  const illegalPush = setupFromFen('k3r3/8/8/3p4/8/8/8/4K3 w - d6 0 12');
  expect(availableEnPassant(illegalPush)).toEqual(['d6']);
  expect(setupProblem(illegalPush)).toBe('position');
});
