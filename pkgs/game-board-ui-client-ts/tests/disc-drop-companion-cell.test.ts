import { expect, test } from 'bun:test';
import { discColumnCell } from '../src/disc-drop-board';

test('a disc board column is named for the companion spotlight as column-N', () => {
  expect(discColumnCell(0)).toBe('column-0');
  expect(discColumnCell(3)).toBe('column-3');
});
