import { describe, expect, test } from 'bun:test';
import { START_FEN } from '@platform/chess-rules-shared/fen';
import {
  capturedPiecesText,
  materialAdvantageLabel,
  materialBalance,
} from '@platform/chess-rules-shared/material';

describe('materialBalance', () => {
  test('reports equal 39 points and no captures from the starting position', () => {
    const balance = materialBalance(START_FEN);
    expect(balance.whitePoints).toBe(39);
    expect(balance.blackPoints).toBe(39);
    expect(balance.whiteAdvantage).toBe(0);
    expect(balance.blackAdvantage).toBe(0);
    expect(balance.capturedByWhite).toEqual([]);
    expect(balance.capturedByBlack).toEqual([]);
    expect(materialAdvantageLabel(balance, 'white')).toBeNull();
    expect(materialAdvantageLabel(balance, 'black')).toBeNull();
  });

  test('computes captured pieces and net material advantage after trades', () => {
    const fen =
      'rnb1kbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3';
    const balance = materialBalance(fen);
    expect(balance.whitePoints).toBe(39);
    expect(balance.blackPoints).toBe(30);
    expect(balance.whiteAdvantage).toBe(9);
    expect(balance.blackAdvantage).toBe(0);
    expect(balance.capturedByWhite).toEqual(['q']);
    expect(balance.capturedByBlack).toEqual([]);
    expect(capturedPiecesText(balance.capturedByWhite, 'white')).toBe('♛');
    expect(materialAdvantageLabel(balance, 'white')).toBe('+9');
    expect(materialAdvantageLabel(balance, 'black')).toBeNull();
  });

  test('handles extra promoted queens without negative capture counts', () => {
    const fen = '4k3/8/8/8/8/8/8/3QQ2K w - - 0 1';
    const balance = materialBalance(fen);
    expect(balance.whitePoints).toBe(18);
    expect(balance.blackPoints).toBe(0);
    expect(balance.whiteAdvantage).toBe(18);
    expect(balance.capturedByBlack).not.toContain('q');
    expect(balance.capturedByWhite).toEqual([
      'q',
      'r',
      'r',
      'b',
      'b',
      'n',
      'n',
      'p',
      'p',
      'p',
      'p',
      'p',
      'p',
      'p',
      'p',
    ]);
  });
});
