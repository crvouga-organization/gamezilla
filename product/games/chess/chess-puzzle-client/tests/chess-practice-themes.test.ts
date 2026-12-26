import { expect, test } from 'bun:test';
import { CHESS_PUZZLE_THEMES } from '@product/chess-puzzle-shared/chess-puzzle-themes';
import { chessPuzzleFeedClient } from '../src/chess-puzzle-feed-client';

test('practice prioritizes specific motifs and keeps the full chess feed filters', () => {
  const themes = chessPuzzleFeedClient.themes;
  expect(themes?.choices.filter((key) => !key.startsWith('tag:'))).toEqual([
    ...CHESS_PUZZLE_THEMES,
  ]);
  expect(themes?.choices).toContain('tag:Sicilian_Defense');
  expect(themes?.label('tag:Sicilian_Defense')).toBe(
    'Opening · Sicilian Defense'
  );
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
