import { expect, test } from 'bun:test';
import { withoutClockTags } from '../src/move-notation';

test('timing metadata is separate from text on either side and on other lines', () => {
  expect(withoutClockTags('A [%clk 0:05:00] B\nC [%emt 0:00:01.2]\nD')).toBe(
    'A B\nC\nD'
  );
  expect(withoutClockTags('[%clk 10:03:00.50] [%emt 0:00:00]')).toBe('');
});

test('other commands and malformed readings stay legible', () => {
  const note = '  [%eval 1.2] [%clk 0:70:00] [%emt 0:00:65] [%clk soon]  ';
  expect(withoutClockTags(note)).toBe(note);
  expect(withoutClockTags('Keep [%clk 0:00:20] [%cal Ga2a4]')).toBe(
    'Keep [%cal Ga2a4]'
  );
});
