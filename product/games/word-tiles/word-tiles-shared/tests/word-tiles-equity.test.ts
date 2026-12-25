import { beforeAll, describe, expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { parseCell } from '../src/word-tiles-board';
import { chooseWordTilesProposal } from '../src/word-tiles-bot';
import {
  benchmarkRack,
  bestExchangePlan,
  evaluateMoveEquity,
  leaveEquity,
  movesNearBestEquity,
  openTripleWordRisk,
} from '../src/word-tiles-equity';
import { DEFAULT_LEXICON_KEY } from '../src/word-tiles-lexicon';
import { generateMoves } from '../src/word-tiles-moves';
import { EMPTY_BOARD, newPosition } from '../src/word-tiles-position';
import { TILES } from '../src/word-tiles-tiles';
import { lexicon } from './word-tiles-fixtures';

beforeAll(async () => {
  await lexicon();
});

function idsOf(letters: string): number[] {
  const taken = new Set<number>();
  return [...letters].map((symbol) => {
    const tile = TILES.find((t) => t.symbol === symbol && !taken.has(t.id));
    if (!tile) throw new Error(`missing tile ${symbol}`);
    taken.add(tile.id);
    return tile.id;
  });
}

describe('rack-leave equity engine', () => {
  test('values blanks and S far above awkward consonants or Q without U', () => {
    expect(leaveEquity(idsOf('?S'))).toBeGreaterThan(leaveEquity(idsOf('AE')));
    expect(leaveEquity(idsOf('QU'))).toBeGreaterThan(leaveEquity(idsOf('QV')));
    expect(leaveEquity(idsOf('ERST'))).toBeGreaterThan(
      leaveEquity(idsOf('UUOO'))
    );
  });

  test('penalizes leftover tiles in endgame when bag is empty', () => {
    expect(leaveEquity([], 0)).toBeGreaterThan(0);
    expect(leaveEquity(idsOf('QZ'), 0)).toBeLessThan(-20);
  });

  test('bestExchangePlan keeps blanks and S while discarding terrible letters', () => {
    const rack = idsOf('?SQVVWW');
    const plan = bestExchangePlan(rack, 50);
    expect(plan).not.toBeNull();
    const keptSymbols = (plan?.keep ?? []).map((id) => TILES[id]?.symbol);
    expect(keptSymbols).toContain('?');
    expect(keptSymbols).toContain('S');
    expect(plan?.discard.length).toBeGreaterThanOrEqual(4);
  });

  test('hard bot chooses strategic exchange on an unplayable or ultra-low-equity rack', async () => {
    const lex = await lexicon();
    const position = newPosition(2, DEFAULT_LEXICON_KEY);
    const badHand = idsOf('SVVWWQG').join(',');
    const proposal = chooseWordTilesProposal({
      position,
      hand: badHand,
      lexicon: lex,
      difficulty: 'hard',
      random: () => 0.5,
    });
    expect(proposal).not.toBeNull();
    expect(proposal).toBe(`swap:${idsOf('VVWWQG').join('.')}`);
  });

  test('detects newly opened triple-word lanes', () => {
    const cells = EMPTY_BOARD.split('');
    const d1 = parseCell('d1') ?? 0;
    cells[d1] = 'A';
    expect(openTripleWordRisk(EMPTY_BOARD, cells.join(''))).toBe(1);
    expect(openTripleWordRisk(cells.join(''), cells.join(''))).toBe(0);
  });

  test('benchmarkRack detects seven-tile bingos on a clean rack', async () => {
    const lex = await lexicon();
    const bench = benchmarkRack({
      board: EMPTY_BOARD,
      rack: idsOf('RETAINS'),
      trie: lex.trie,
      budget: 20_000,
    });
    expect(bench.hasSevenTilePlay).toBe(true);
    expect(bench.bestScore).toBeGreaterThanOrEqual(70);
  });
});

test.each([0, 6, 50])(
  'with %i tiles in the bag the moves near the best equity match judging every move alone',
  async (bag) => {
    const { trie } = await lexicon();
    const rack = idsOf('RETAIN?');
    const search = { board: EMPTY_BOARD, rack, trie, budget: 40_000 };
    const { moves } = generateMoves(search);
    const judged = moves
      .map((move) => evaluateMoveEquity(move, rack, bag))
      .sort((a, b) => b.equity - a.equity || b.move.score - a.move.score);
    const { equity } = present(judged[0], 'the best move');
    expect(judged.length).toBeGreaterThan(1_000);
    for (const margin of [0, 0.1, 5, 1_000])
      expect(movesNearBestEquity(moves, rack, bag, margin)).toEqual(
        judged.filter((move) => move.equity >= equity - margin)
      );
  }
);
