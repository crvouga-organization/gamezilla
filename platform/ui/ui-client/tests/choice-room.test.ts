import { expect, test } from 'bun:test';
import { chipRows } from '../src/chip-group/index';
import { segmentsFit } from '../src/segmented-control/index';

const letters = (count: number) => 'n'.repeat(count);
const times = (count: number, label: string) =>
  Array.from({ length: count }, () => label);

test('chips count the rows they fill on the narrowest phone', () => {
  for (const [labels, rows] of [
    [[], 1],
    [['Easy', 'Medium', 'Hard'], 1],
    [['Untimed', '3 + 2', '5 min', '10 min', 'Custom'], 2],
    [['Round robin', 'Arena', 'Swiss'], 1],
    [times(3, letters(16)), 3],
    [[letters(34)], 1],
    [times(2, letters(15)), 1],
    [[letters(15), letters(16)], 2],
  ] as const)
    expect(chipRows(labels, 'text')).toBe(rows);
});

test('a chip with a picture is wider', () => {
  expect(chipRows(['Round robin', 'Arena', 'Swiss'], 'icon')).toBe(2);
  expect(chipRows([letters(10), letters(11)], 'icon')).toBe(1);
  expect(chipRows(times(2, letters(11)), 'icon')).toBe(2);
  expect(chipRows([letters(30)], 'icon')).toBe(1);
  expect(chipRows([letters(31)], 'icon')).toBe(Number.POSITIVE_INFINITY);
});

test('a chip that is wider than a row, or not plain text, never fits', () => {
  expect(chipRows([letters(35)], 'text')).toBe(Number.POSITIVE_INFINITY);
  expect(chipRows(['Easy', letters(35)], 'text')).toBe(
    Number.POSITIVE_INFINITY
  );
  expect(chipRows(['Easy', 5], 'text')).toBe(Number.POSITIVE_INFINITY);
});

test('segments fit while the longest word fits its share of the track', () => {
  for (const [count, longest] of [
    [1, 31],
    [2, 15],
    [3, 9],
    [4, 6],
  ] as const) {
    const others = times(count - 1, 'on');
    expect(segmentsFit([letters(longest), ...others])).toBe(true);
    expect(segmentsFit([letters(longest + 1), ...others])).toBe(false);
    expect(segmentsFit([`${letters(longest)} on`, ...others])).toBe(true);
    expect(segmentsFit([...others, `on ${letters(longest + 1)}`])).toBe(false);
  }
});

test('a track without segments has nothing to fit', () => {
  expect(() => segmentsFit([])).toThrow('segment count must be positive');
});
