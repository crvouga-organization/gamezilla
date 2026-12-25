import { expect, test } from 'bun:test';
import { heartsFrame } from '@product/hearts-client/hearts-frame';

// regression: hearts-table-narrowed-to-a-square-board
test('the table lays itself out, so the stage never narrows it to a square board', () => {
  expect(heartsFrame.playfield).toBe('card-table');
});
