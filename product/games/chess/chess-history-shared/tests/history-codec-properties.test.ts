import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';
import {
  engineLegalMoves,
  isCapture,
} from '@product/chess-companion-shared/engine-moves';
import {
  CLOCK_QUANT_BANDS_V1,
  MAX_CLOCK_MS_V1,
} from '@product/chess-history-shared/clock-history-v1';
import {
  decodeChessHistory,
  encodeChessHistory,
} from '@product/chess-history-shared/history-codec';
import {
  createPositionCursor,
  stepPositionCursor,
} from '@product/chess-history-shared/move-order-v1';
import { chessMoveInput } from '@product/chess-match-shared/chess-line';
import { Chess, DEFAULT_POSITION } from 'chess.js';
import fc from 'fast-check';

const CUSTOM_START_FENS = [
  DEFAULT_POSITION,
  'rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2',
  'r3k2r/pppq1ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPPQ1PPP/R3K2R w KQkq - 6 9',
  '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
  '4k3/P2p3p/8/8/8/8/p2P3P/4K3 b - - 4 22',
  'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
] as const;

function maxStepErrorFor(ms: number): number {
  const clamped = Math.min(Math.max(ms, 0), MAX_CLOCK_MS_V1);
  for (const band of CLOCK_QUANT_BANDS_V1) {
    if (clamped < band.endMs) return band.stepMs / 2;
  }
  return 300_000;
}

function randomLegalGame(
  startFen: string,
  seed: number,
  maxPlies: number
): { readonly moves: readonly string[]; readonly board: Chess } {
  const random = createHarnessIds(seed).random;
  const cursor = createPositionCursor(startFen);
  const board = new Chess(startFen);
  const moves: string[] = [];
  for (let ply = 0; ply < maxPlies; ply++) {
    const legal = engineLegalMoves(cursor.board);
    if (legal.length === 0) break;
    const captures = legal.filter((move) => isCapture(cursor.board, move));
    const pool = captures.length > 0 && random() < 0.35 ? captures : legal;
    const chosen = present(
      pool[Math.floor(random() * pool.length)],
      'a legal move'
    );
    const step = stepPositionCursor(cursor, chosen, legal);
    board.move(chessMoveInput(step.uci));
    moves.push(step.uci);
    if (board.isGameOver()) break;
  }
  return { moves, board };
}

function assertExactChessReplay(
  encoded: Uint8Array,
  startFen: string,
  board: Chess
): void {
  const decoded = decodeChessHistory(encoded);
  expect(decoded.ok).toBe(true);
  if (!decoded.ok) return;
  expect(decoded.value.startFen).toBe(startFen);
  expect(decoded.value.finalFen).toBe(board.fen());
  expect(decoded.value.moves).toEqual(
    board.history({ verbose: true }).map((move) => ({
      uci: move.lan,
      san: move.san,
      beforeFen: move.before,
      afterFen: move.after,
    }))
  );
  expect(decoded.value.remainingClocksMs).toBeNull();
  expect(decoded.value.clockByteLength).toBe(0);
  const reencoded = encodeChessHistory({
    moves: decoded.value.moves.map((move) => move.uci),
    startFen: decoded.value.startFen,
  });
  expect(reencoded.ok).toBe(true);
  if (reencoded.ok) expect(reencoded.value).toEqual(encoded);
}

test('random legal games from default and custom FENs round-trip identically to chess.js', () => {
  assertProperty(
    'random legal games from default and custom FENs round-trip identically to chess.js',
    fc.property(
      fc.constantFrom(...CUSTOM_START_FENS),
      fc.integer({ min: 1, max: 100_000 }),
      fc.integer({ min: 0, max: 110 }),
      (startFen, seed, maxPlies) => {
        const { moves, board } = randomLegalGame(startFen, seed, maxPlies);
        const encoded = encodeChessHistory({ moves, startFen });
        expect(encoded.ok).toBe(true);
        if (!encoded.ok) return;
        assertExactChessReplay(encoded.value, startFen, board);
      }
    ),
    { numRuns: 40, seed: 20261231 }
  );
}, 30_000);

const CLOCK_SAMPLE_ARB = fc.oneof(
  fc.integer({ min: 0, max: 30_000 }),
  fc.integer({ min: 30_000, max: 120_000 }),
  fc.integer({ min: 120_000, max: 600_000 }),
  fc.integer({ min: 600_000, max: 3_600_000 }),
  fc.integer({ min: 3_600_000, max: MAX_CLOCK_MS_V1 + 60_000 })
);

function assertClockBounds(
  actual: readonly (number | null)[] | null,
  original: readonly (number | null)[]
): void {
  expect(actual).not.toBeNull();
  if (actual === null) return;
  expect(actual.length).toBe(original.length);
  for (let index = 0; index < original.length; index++) {
    const source = original[index] ?? null;
    const restored = actual[index] ?? null;
    if (source === null) {
      expect(restored).toBeNull();
      continue;
    }
    expect(restored).not.toBeNull();
    if (restored === null) continue;
    const expected = Math.min(source, MAX_CLOCK_MS_V1);
    expect(Math.abs(restored - expected)).toBeLessThanOrEqual(
      maxStepErrorFor(expected)
    );
  }
}

test('random dense and sparse clock histories round-trip within per-band quantization bounds', () => {
  assertProperty(
    'random dense and sparse clock histories round-trip within per-band quantization bounds',
    fc.property(
      fc.integer({ min: 1, max: 100_000 }),
      fc.integer({ min: 0, max: 60 }),
      fc.constantFrom<'dense' | 'sparse'>('dense', 'sparse'),
      fc.array(CLOCK_SAMPLE_ARB, { minLength: 60, maxLength: 60 }),
      (seed, maxPlies, mode, pool) => {
        const { moves, board } = randomLegalGame(
          DEFAULT_POSITION,
          seed,
          maxPlies
        );
        const clocks: (number | null)[] = moves.map((_, index) => {
          if (mode === 'sparse' && (index + seed) % 5 === 0) return null;
          return pool[index] ?? 0;
        });
        const encoded = encodeChessHistory({
          moves,
          remainingClocksMs: clocks,
        });
        expect(encoded.ok).toBe(true);
        if (!encoded.ok) return;
        const decoded = decodeChessHistory(encoded.value);
        expect(decoded.ok).toBe(true);
        if (!decoded.ok) return;
        expect(decoded.value.finalFen).toBe(board.fen());
        assertClockBounds(decoded.value.remainingClocksMs, clocks);
        const reencoded = encodeChessHistory({
          moves,
          remainingClocksMs: decoded.value.remainingClocksMs ?? [],
        });
        expect(reencoded.ok).toBe(true);
        if (reencoded.ok) expect(reencoded.value).toEqual(encoded.value);
      }
    ),
    { numRuns: 40, seed: 424242 }
  );
}, 30_000);
