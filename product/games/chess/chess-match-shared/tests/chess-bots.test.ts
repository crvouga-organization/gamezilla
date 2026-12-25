import { describe, expect, test } from 'bun:test';
import { chessBots, chessRules } from '@libs/chess-rules-shared-ts/chess-rules';

describe('chessBots', () => {
  test('exposes easy, medium, and hard difficulty levels', () => {
    expect(chessBots.difficulties).toEqual(['easy', 'medium', 'hard']);
  });

  test('returns null on checkmate and stalemate positions', () => {
    const checkmate =
      'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
    const stalemate = '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1';
    for (const difficulty of chessBots.difficulties) {
      expect(
        chessBots.choose(checkmate, difficulty, () => 0.5, null)
      ).toBeNull();
      expect(
        chessBots.choose(stalemate, difficulty, () => 0.5, null)
      ).toBeNull();
    }
  });

  test('always returns legal canonical moves across promotion, en passant, castling, and check', () => {
    const fens = [
      chessRules.initial(),
      '7k/P7/8/8/8/8/8/6K1 w - - 0 1',
      '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1',
      'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1',
      '4k3/8/8/8/8/8/4q3/4K3 w - - 0 1',
    ];
    for (const fen of fens) {
      const legal = chessRules.legal(fen);
      for (const difficulty of chessBots.difficulties) {
        const move = chessBots.choose(fen, difficulty, () => 0.25, null);
        expect(move).not.toBeNull();
        if (move !== null) expect(legal).toContain(move);
      }
    }
  });

  test('medium and hard find mate-in-1 and capture an undefended queen', () => {
    const mateInOne = '6k1/5ppp/8/8/8/8/5Q2/4R1K1 w - - 0 1';
    expect(chessBots.choose(mateInOne, 'medium', () => 0, null)).toBe('e1e8');
    expect(chessBots.choose(mateInOne, 'hard', () => 0, null)).toBe('e1e8');

    const hangingQueen = '4k3/8/8/3q4/8/8/3Q4/4K3 w - - 0 1';
    expect(chessBots.choose(hangingQueen, 'medium', () => 0, null)).toBe(
      'd2d5'
    );
    expect(chessBots.choose(hangingQueen, 'hard', () => 0, null)).toBe('d2d5');
  });

  test('hard avoids hanging a queen to a defended pawn capture', () => {
    const poisonedPawn = '4k3/2p5/3p4/8/8/8/3Q4/4K3 w - - 0 1';
    const move = chessBots.choose(poisonedPawn, 'hard', () => 0, null);
    expect(move).not.toBeNull();
    expect(move).not.toBe('d2d6');
  });
});

test('hard finds a quiet move that forces mate against every reply', () => {
  const position = '7k/8/5K2/8/8/8/8/Q7 w - - 0 1';
  const move = chessBots.choose(position, 'hard', () => 0, null);
  const attack = chessRules.play(position, move ?? '', '', []);
  expect(attack?.winner).toBeNull();
  if (!attack) throw new Error('Expected a legal attack');
  const replies = chessRules.legal(attack.position);
  expect(replies.length).toBeGreaterThan(0);
  for (const reply of replies) {
    const defense = chessRules.play(attack.position, reply, '', []);
    if (!defense) throw new Error('Expected a legal reply');
    const finish = chessBots.choose(defense.position, 'hard', () => 0, null);
    expect(
      chessRules.play(defense.position, finish ?? '', '', [])?.winner
    ).toBe('white');
  }
});

test('medium varies sound opening moves while hard stays reproducible', () => {
  const position = chessRules.initial();
  const options = (difficulty: 'medium' | 'hard') =>
    new Set(
      [0, 0.9].map((sample) =>
        chessBots.choose(position, difficulty, () => sample, null)
      )
    );
  expect(options('medium').size).toBe(2);
  expect(options('hard').size).toBe(1);
});
