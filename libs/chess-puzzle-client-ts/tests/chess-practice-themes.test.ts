import { expect, test } from 'bun:test';
import { CHESS_PUZZLE_THEMES } from '@libs/chess-puzzle-shared-ts/chess-puzzle-themes';
import { chessPuzzlesClient } from '../src/chess-puzzles-client';

test('practice prioritizes specific motifs and keeps the full chess feed filters', () => {
  const themes = chessPuzzlesClient.themes;
  expect(themes?.choices).toEqual(CHESS_PUZZLE_THEMES);
  const practice = themes?.practice ?? [];
  expect(new Set(practice).size).toBe(practice.length);
  for (const theme of practice) expect(themes?.choices).toContain(theme);
  for (const theme of ['fork', 'pin', 'backRankMate', 'rookEndgame']) {
    expect(practice).toContain(theme);
    expect(practice.indexOf(theme)).toBeLessThan(practice.indexOf('mateIn2'));
  }
  expect(themes?.label('backRankMate')).toBe('Back rank mate');
  for (const theme of [
    'opening',
    'middlegame',
    'endgame',
    'oneMove',
    'short',
    'long',
    'veryLong',
    'master',
    'masterVsMaster',
    'superGM',
    'advantage',
    'equality',
    'crushing',
  ]) {
    expect(themes?.choices).toContain(theme);
    expect(practice).not.toContain(theme);
  }
});
