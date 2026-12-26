import { describe, expect, test } from 'bun:test';

import { normalizeTextForTts } from '@platform/tts-shared/normalize-text-for-tts';

describe('normalizeTextForTts', () => {
  test('replaces em dash with comma', () => {
    expect(
      normalizeTextForTts('Checkmate is in the air — can you find it?')
    ).toBe('Checkmate is in the air, can you find it?');
  });

  test('replaces en dash with comma', () => {
    expect(normalizeTextForTts('Back rank – worth a look')).toBe(
      'Back rank, worth a look'
    );
  });

  test('leaves chess square hyphens alone', () => {
    expect(normalizeTextForTts('e2-e4 misses. You are close.')).toBe(
      'e2-e4 misses. You are close.'
    );
  });

  test('replaces curly quotes and ellipsis', () => {
    expect(normalizeTextForTts('“Nice”… done')).toBe('"Nice"... done');
  });

  test('passes through plain ASCII unchanged', () => {
    expect(normalizeTextForTts('You got it. Well played.')).toBe(
      'You got it. Well played.'
    );
  });

  test('trims surrounding whitespace around multiple dashes', () => {
    expect(normalizeTextForTts('First\t\t—\t\tsecond — — third–fourth')).toBe(
      'First, second, , third, fourth'
    );
  });

  test('handles long repeated tab runs in linear time', () => {
    const repeatedTabs = '\t'.repeat(200_000);
    expect(normalizeTextForTts(`start${repeatedTabs}end`)).toBe(
      `start${repeatedTabs}end`
    );
    expect(normalizeTextForTts(`start${repeatedTabs}—${repeatedTabs}end`)).toBe(
      'start, end'
    );
  });
});
