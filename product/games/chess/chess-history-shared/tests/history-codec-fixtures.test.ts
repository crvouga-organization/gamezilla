import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';
import { moveUci } from '@product/chess-companion-shared/engine-move-code';
import { EnginePosition } from '@product/chess-companion-shared/engine-position';
import {
  CLOCK_QUANT_BANDS_V1,
  CLOCK_RESOLUTION_POLICY,
  dequantizeClockTick,
  MAX_CLOCK_TICK_V1,
  quantizeClockMs,
} from '@product/chess-history-shared/clock-history-v1';
import {
  CHESS_HISTORY_FORMAT_VERSION,
  decodeChessHistory,
  encodeChessHistory,
} from '@product/chess-history-shared/history-codec';
import {
  MOVE_PREFIX_BUCKETS_V1,
  orderedLegalMovesV1,
} from '@product/chess-history-shared/move-order-v1';
import { chooseChessBotMove } from '@product/chess-match-shared/chess-bots';
import { Chess, DEFAULT_POSITION } from 'chess.js';

const POSTGRES_SHORT_VARLENA_MAX = 126;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(
    ''
  );
}

function fromHex(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function playSan(
  sans: readonly string[],
  startFen?: string
): { readonly moves: readonly string[]; readonly board: Chess } {
  const board = startFen === undefined ? new Chess() : new Chess(startFen);
  const moves = sans.map((san) => board.move(san).lan);
  return { moves, board };
}

function longQuietGame(
  seed: number,
  targetPlies: number
): { readonly moves: readonly string[]; readonly board: Chess } {
  const random = createHarnessIds(seed).random;
  const board = new Chess();
  const moves: string[] = [];
  for (let ply = 0; ply < targetPlies && !board.isGameOver(); ply++) {
    const legal = board.moves({ verbose: true });
    const quiet = legal.filter((move) => !move.captured && !move.promotion);
    const pool = quiet.length > 0 && ply < 180 ? quiet : legal;
    const chosen = present(
      pool[Math.floor(random() * pool.length)],
      'a legal move'
    );
    board.move(chosen.san);
    moves.push(chosen.lan);
  }
  return { moves, board };
}

type GoldenFixture = {
  readonly name: string;
  readonly startFen?: string;
  readonly sans?: readonly string[];
  readonly seedLong?: number;
  readonly remainingClocksMs?: readonly (number | null)[];
  readonly expectedClocksMs: readonly (number | null)[] | null;
  readonly hex: string;
};

const GOLDEN_FIXTURES: readonly GoldenFixture[] = [
  {
    name: 'empty-untimed',
    sans: [],
    expectedClocksMs: null,
    hex: '0100006b',
  },
  {
    name: 'empty-timed',
    sans: [],
    remainingClocksMs: [],
    expectedClocksMs: [],
    hex: '01020041',
  },
  {
    name: 'castling-both',
    sans: ['d4', 'd5', 'Nc3', 'Nf6', 'Bf4', 'e6', 'Qd2', 'Be7', 'O-O-O', 'O-O'],
    expectedClocksMs: null,
    hex: '01000a01c5e0cb20001a',
  },
  {
    name: 'en-passant',
    sans: ['e4', 'a6', 'e5', 'd5', 'exd6', 'cxd6', 'Nf3', 'Nf6'],
    expectedClocksMs: null,
    hex: '01000839aa00944060',
  },
  {
    name: 'all-four-promotions',
    startFen: '8/P1P1P1P1/8/8/8/7k/8/4K3 w - - 0 1',
    sans: ['a8=Q', 'Kh4', 'c8=R', 'Kg5', 'e8=B', 'Kf6', 'g8=N+'],
    expectedClocksMs: null,
    hex: '010123382f50315031503150312f382f382f382f376b2f382f344b332077202d202d20302031076b8e7948807b',
  },
  {
    name: 'checkmate',
    sans: ['f3', 'e5', 'g4', 'Qh4#'],
    expectedClocksMs: null,
    hex: '010004c666000a',
  },
  {
    name: 'stalemate',
    sans: [
      'e3',
      'a5',
      'Qh5',
      'Ra6',
      'Qxa5',
      'h5',
      'Qxc7',
      'Rah6',
      'h4',
      'f6',
      'Qxd7+',
      'Kf7',
      'Qxb7',
      'Qd3',
      'Qxb8',
      'Qh7',
      'Qxc8',
      'Kg6',
      'Qe6',
    ],
    expectedClocksMs: null,
    hex: '010013be0db81623b75632e7be3a15b60036',
  },
  {
    name: 'long-208-plies',
    seedLong: 7,
    expectedClocksMs: null,
    hex: '0100d001cd79ac4f1e7c431e4c96864bc56dd9ab764d4aef3efae3c7bb5f02ad333c9b737164b24b46aa6b819ad7a756dc54c98b761d3972e198db93876dd9f267cb3cfab167cf4d78f938334f0d7466d9873df567e26ac7339f7e6c37e5e3df5d58f5c7663cbb36e0d38b813d3a31efe0d7660be1df9f87b75ebdfab65f4e8e4eee2e3e071b566cf9781c4e466d1c1bf1b6e3d9c3c77c7a2a0d38401e764e763529e995f7e6e437c5db00b6',
  },
  {
    name: 'custom-fen-black-to-move',
    startFen: 'rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2',
    sans: ['c5', 'd4', 'cxd4', 'Nf3'],
    expectedClocksMs: null,
    hex: '01013b726e62716b626e722f70707031707070702f382f337050332f382f382f50505050315050502f524e42514b424e522062204b516b71202d2030203204811258',
  },
  {
    name: 'custom-fen-promo-mate',
    startFen: '6k1/4P1pp/8/8/8/8/6PP/6K1 w - - 12 48',
    sans: ['e8=Q#'],
    expectedClocksMs: null,
    hex: '010125366b312f34503170702f382f382f382f382f3650502f364b312077202d202d20313220343801005d',
  },
  {
    name: 'timed-dense-all-bands',
    sans: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7'],
    remainingClocksMs: [
      2_592_000_000, 86_400_000, 3_600_000, 600_000, 120_000, 30_000, 18_420,
      31_200, 20_400, 120,
    ],
    expectedClocksMs: [
      2_592_000_000, 86_400_000, 3_600_000, 600_000, 120_000, 30_000, 18_400,
      31_000, 20_400, 100,
    ],
    hex: '01020a262e5b650310cd82583eacefc679f840bf0637e088fe000fc025f045806b',
  },
  {
    name: 'timed-sparse-nulls',
    sans: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6'],
    remainingClocksMs: [null, 180_000, 174_200, null, 176_000, 171_400],
    expectedClocksMs: [null, 180_000, 174_000, null, 176_000, 172_000],
    hex: '0106060298e31043fd0fdbcf502c',
  },
];

function materializeFixture(fixture: GoldenFixture) {
  if (fixture.seedLong !== undefined)
    return longQuietGame(fixture.seedLong, 220);
  return playSan(fixture.sans ?? [], fixture.startFen);
}

test.each(GOLDEN_FIXTURES)(
  'frozen golden fixture %s round-trips byte-for-byte',
  (fixture) => {
    const { moves, board } = materializeFixture(fixture);
    const startFen = fixture.startFen ?? DEFAULT_POSITION;
    const encoded = encodeChessHistory({
      moves,
      ...(fixture.startFen === undefined ? {} : { startFen: fixture.startFen }),
      ...(fixture.remainingClocksMs === undefined
        ? {}
        : { remainingClocksMs: fixture.remainingClocksMs }),
    });
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) return;
    expect(toHex(encoded.value)).toBe(fixture.hex);
    const decoded = decodeChessHistory(fromHex(fixture.hex));
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.version).toBe(CHESS_HISTORY_FORMAT_VERSION);
    expect(decoded.value.clockResolutionPolicy).toBe(CLOCK_RESOLUTION_POLICY);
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
    expect(decoded.value.remainingClocksMs).toEqual(fixture.expectedClocksMs);
    if (fixture.remainingClocksMs === undefined)
      expect(decoded.value.clockByteLength).toBe(0);
  }
);

test('frozen v1 fixture ending flags distinguish checkmate and stalemate', () => {
  expect(playSan(['f3', 'e5', 'g4', 'Qh4#']).board.isCheckmate()).toBe(true);
  const stalemate = GOLDEN_FIXTURES.find((entry) => entry.name === 'stalemate');
  expect(
    playSan(present(stalemate?.sans, 'stalemate line')).board.isStalemate()
  ).toBe(true);
});

test('frozen v1 prefix code table is prefix-free, contiguous, and covers 218+ legal moves', () => {
  let expectedBase = 0;
  const prefixes: string[] = [];
  for (const bucket of MOVE_PREFIX_BUCKETS_V1) {
    expect(bucket.base).toBe(expectedBase);
    expectedBase += 2 ** bucket.payloadBits;
    const code = bucket.prefixBits
      .toString(2)
      .padStart(bucket.prefixLength, '0');
    for (const prior of prefixes) {
      expect(code.startsWith(prior)).toBe(false);
      expect(prior.startsWith(code)).toBe(false);
    }
    prefixes.push(code);
  }
  expect(expectedBase).toBeGreaterThanOrEqual(218);
});

test('frozen v1 clock quantization bands are contiguous and bijective on ticks', () => {
  let expectedStart = 0;
  let expectedTick = 0;
  for (const band of CLOCK_QUANT_BANDS_V1) {
    expect(band.startMs).toBe(expectedStart);
    expect(band.baseTick).toBe(expectedTick);
    expect((band.endMs - band.startMs) / band.stepMs).toBe(band.steps);
    expectedStart = band.endMs;
    expectedTick += band.steps;
  }
  expect(expectedTick).toBe(MAX_CLOCK_TICK_V1);
  for (let tick = 0; tick <= MAX_CLOCK_TICK_V1; tick++) {
    expect(quantizeClockMs(dequantizeClockTick(tick))).toBe(tick);
  }
});

test('v1 move ordering is deterministic across repeated calls', () => {
  const position = new EnginePosition(DEFAULT_POSITION);
  const first = orderedLegalMovesV1(position).map(moveUci);
  const second = orderedLegalMovesV1(new EnginePosition(DEFAULT_POSITION)).map(
    moveUci
  );
  expect(first).toEqual(second);
  expect(first.length).toBe(20);
});

function playBotGame(
  seed: number,
  difficulty: 'easy' | 'medium',
  plies: number
): string[] {
  const random = createHarnessIds(seed).random;
  const board = new Chess();
  const moves: string[] = [];
  for (let ply = 0; ply < plies && !board.isGameOver(); ply++) {
    const uci = chooseChessBotMove(board.fen(), difficulty, random);
    if (uci === null) break;
    board.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      ...(uci[4] === undefined ? {} : { promotion: uci[4] }),
    });
    moves.push(uci);
  }
  return moves;
}

function simulatedClocks(
  plies: number,
  baseMs: number,
  incrementMs: number,
  seed: number
): number[] {
  const random = createHarnessIds(seed).random;
  const left = [baseMs, baseMs];
  const clocks: number[] = [];
  for (let ply = 0; ply < plies; ply++) {
    const side = ply & 1;
    const budget = left[side] ?? 0;
    const spent = Math.min(
      budget,
      Math.round(Math.max(400, budget * (0.01 + random() * 0.05)))
    );
    const next = Math.max(0, budget - spent + incrementMs);
    left[side] = next;
    clocks.push(next);
  }
  return clocks;
}

test('representative 70-ply games stay within the 126-byte short varlena threshold', () => {
  const controls = [
    { name: '1+0', base: 60_000, inc: 0 },
    { name: '3+2', base: 180_000, inc: 2_000 },
    { name: '5+3', base: 300_000, inc: 3_000 },
    { name: '10+0', base: 600_000, inc: 0 },
  ] as const;
  const suites = [
    { label: 'easy', difficulty: 'easy', seed: 117 },
    { label: 'medium', difficulty: 'medium', seed: 531 },
  ] as const;
  for (const suite of suites) {
    const moves = playBotGame(suite.seed, suite.difficulty, 70);
    expect(moves.length).toBe(70);
    const untimed = encodeChessHistory({ moves });
    expect(untimed.ok).toBe(true);
    if (!untimed.ok) return;
    expect(untimed.value.length).toBeLessThanOrEqual(
      POSTGRES_SHORT_VARLENA_MAX
    );
    for (const control of controls) {
      const clocks = simulatedClocks(
        moves.length,
        control.base,
        control.inc,
        suite.seed + 900
      );
      const timed = encodeChessHistory({ moves, remainingClocksMs: clocks });
      expect(timed.ok).toBe(true);
      if (!timed.ok) return;
      expect(timed.value.length).toBeLessThanOrEqual(
        POSTGRES_SHORT_VARLENA_MAX
      );
    }
  }
});
