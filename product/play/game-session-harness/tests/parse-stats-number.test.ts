import { expect, test } from 'bun:test';
import { parseStatsNumber } from '@product/game-session-harness/puzzle-stats-records';

test('parses a plain number', () => {
  expect(parseStatsNumber('42')).toBe(42);
});

test('parses a trailing percent sign', () => {
  expect(parseStatsNumber('87%')).toBe(87);
});

test('parses a percent sign surrounded by whitespace', () => {
  expect(parseStatsNumber('  87%  ')).toBe(87);
});

test('strips every percent sign, not just the first', () => {
  expect(parseStatsNumber('8%7%')).toBe(87);
  expect(parseStatsNumber('%8%7%%')).toBe(87);
});

test('returns null for text without a number', () => {
  expect(parseStatsNumber('n/a')).toBeNull();
  expect(parseStatsNumber('')).toBeNull();
  expect(parseStatsNumber('%%')).toBeNull();
});
