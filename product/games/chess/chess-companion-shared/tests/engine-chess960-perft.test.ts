import { expect, setDefaultTimeout, test } from 'bun:test';
import { engineLegalMoves } from '@product/chess-companion-shared/engine-moves';
import { EnginePosition } from '@product/chess-companion-shared/engine-position';

setDefaultTimeout(60_000);

const MOST_STEPS = 5_000_000;

function perft(position: EnginePosition, depth: number): number {
  const levels = [engineLegalMoves(position)];
  let games = 0;
  for (let step = 0; step < MOST_STEPS; step++) {
    const moves = levels.at(-1);
    if (moves === undefined) return games;
    if (levels.length === depth) games += moves.length;
    const move = levels.length === depth ? undefined : moves.pop();
    if (move === undefined) {
      levels.pop();
      if (levels.length > 0) position.unmake();
    } else {
      position.make(move);
      levels.push(engineLegalMoves(position));
    }
  }
  throw new Error(`Counting to depth ${depth} did not finish`);
}

const PUBLISHED: readonly [fen: string, counts: readonly number[]][] = [
  [
    'bqnb1rkr/pp3ppp/3ppn2/2p5/5P2/P2P4/NPP1P1PP/BQ1BNRKR w HFhf - 2 9',
    [21, 528, 12_189, 326_672],
  ],
  [
    '2nnrbkr/p1qppppp/8/1ppb4/6PP/3PP3/PPP2P2/BQNNRBKR w HEhe - 1 9',
    [21, 807, 18_002, 667_366],
  ],
  [
    'b1q1rrkb/pppppppp/3nn3/8/P7/1PPP4/4PPPP/BQNNRKRB w GE - 1 9',
    [20, 479, 10_471, 273_318],
  ],
  [
    'qbbnnrkr/2pp2pp/p7/1p2pp2/8/P3PP2/1PPP1KPP/QBBNNR1R w hf - 0 9',
    [22, 593, 13_440, 382_958],
  ],
  [
    '1nbbnrkr/p1p1ppp1/3p4/1p3P1p/3Pq2P/8/PPP1P1P1/QNBBNRKR w HFhf - 0 9',
    [28, 1120, 31_058, 1_171_749],
  ],
  [
    'qnbnr1kr/ppp1b1pp/4p3/3p1p2/8/2NPP3/PPP1BPPP/QNB1R1KR w HEhe - 1 9',
    [29, 899, 26_578, 824_055],
  ],
  [
    'q1bnrkr1/ppppp2p/2n2p2/4b1p1/2NP4/8/PPP1PPPP/QNB1RRKB w ge - 1 9',
    [30, 860, 24_566, 732_757],
  ],
  [
    'qbn1brkr/ppp1p1p1/2n4p/3p1p2/P7/6PP/QPPPPP2/1BNNBRKR w HFhf - 0 9',
    [25, 635, 17_054, 465_806],
  ],
  [
    'qnnbbrkr/1p2ppp1/2pp3p/p7/1P5P/2NP4/P1P1PPP1/Q1NBBRKR w HFhf - 0 9',
    [24, 572, 15_243, 384_260],
  ],
  [
    'qn1rbbkr/ppp2p1p/1n1pp1p1/8/3P4/P6P/1PP1PPPK/QNNRBB1R w hd - 2 9',
    [28, 811, 23_175, 679_699],
  ],
  [
    'qnr1bkrb/pppp2pp/3np3/5p2/8/P2P2P1/NPP1PP1P/QN1RBKRB w GDg - 3 9',
    [33, 823, 26_895, 713_420],
  ],
  [
    'qb1nrkbr/1pppp1p1/1n3p2/p1B4p/8/3P1P1P/PPP1P1P1/QBNNRK1R w HEhe - 0 9',
    [31, 855, 25_620, 735_703],
  ],
  [
    'qnnbrk1r/1p1ppbpp/2p5/p4p2/2NP3P/8/PPP1PPP1/Q1NBRKBR w HEhe - 0 9',
    [26, 790, 21_238, 642_367],
  ],
  [
    '1qnrkbbr/1pppppp1/p1n4p/8/P7/1P1N1P2/2PPP1PP/QN1RKBBR w HDhd - 0 9',
    [37, 883, 32_187, 815_535],
  ],
  [
    'qn1rkrbb/pp1p1ppp/2p1p3/3n4/4P2P/2NP4/PPP2PP1/Q1NRKRBB w FDfd - 1 9',
    [24, 585, 14_769, 356_950],
  ],
  [
    'qbb1rnkr/ppp3pp/4n3/3ppp2/1P3PP1/8/P1PPPN1P/QBB1RNKR w HEhe - 0 9',
    [28, 696, 20_502, 541_886],
  ],
  [
    'nrk1bbnr/p1q1pppp/1ppp4/8/3P3P/4K3/PPP1PPP1/NR1QBBNR w hb - 0 9',
    [30, 719, 21_683, 541_389],
  ],
];

test.each(PUBLISHED)(
  'the published Chess960 move counts hold in %s',
  (fen, counts) => {
    const position = new EnginePosition(fen);
    expect(counts.map((_, index) => perft(position, index + 1))).toEqual([
      ...counts,
    ]);
  }
);
