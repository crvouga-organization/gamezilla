import { expect, test } from 'bun:test';
import { decodeMappings, markExecuted } from '../src/executed-ranges';

test('an inner range that never ran overrides the executed range around it', () => {
  const executed = new Uint8Array(10);
  markExecuted(executed, [
    {
      ranges: [
        { startOffset: 0, endOffset: 10, count: 1 },
        { startOffset: 3, endOffset: 6, count: 0 },
      ],
    },
  ]);
  expect([...executed]).toEqual([1, 1, 1, 0, 0, 0, 1, 1, 1, 1]);
});

test('source map mappings become one-based lines and columns at generated offsets', () => {
  expect(decodeMappings('AAAA;AACA', 'ab\ncd')).toEqual([
    { offset: 0, source: 0, line: 1, column: 1 },
    { offset: 3, source: 0, line: 2, column: 1 },
  ]);
});

test('a malformed source map segment is rejected', () => {
  expect(() => decodeMappings('!', '')).toThrow('Malformed source map segment');
});
