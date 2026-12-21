import { describe, expect, test } from 'bun:test';
import { i18n } from '@lingui/core';
import { chessStanding } from '../src/chess-standing';

i18n.loadAndActivate({ locale: 'en', messages: {} });

const ENGINE_NOTATION = /^[+-]?\d|^M\d|^[01]–[01]$/;

describe('chessStanding', () => {
  // regression: chess-review-chip-shows-engine-notation
  test('says who stands better in words, never in engine notation', () => {
    for (let share = 0; share <= 1; share += 0.01)
      for (const score of ['+0.9', '-2.4', '0.0', 'M2', 'M1', '1–0', '0–1'])
        expect(chessStanding({ score, whiteShare: share })).not.toMatch(
          ENGINE_NOTATION
        );
  });

  test('names the leader and how far ahead', () => {
    expect(chessStanding({ score: '0.1', whiteShare: 0.51 })).toBe('Even');
    expect(chessStanding({ score: '+0.9', whiteShare: 0.58 })).toBe(
      'White better'
    );
    expect(chessStanding({ score: '-2.0', whiteShare: 0.32 })).toBe(
      'Black ahead'
    );
    expect(chessStanding({ score: '+6.0', whiteShare: 0.9 })).toBe(
      'White winning'
    );
  });

  test('a forced mate and a finished game say so', () => {
    expect(chessStanding({ score: 'M2', whiteShare: 0 })).toBe('Mate in 2');
    expect(chessStanding({ score: 'M1', whiteShare: 1 })).toBe('Mate in 1');
    expect(chessStanding({ score: '1–0', whiteShare: 1 })).toBe('White won');
  });
});
