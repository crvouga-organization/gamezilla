import { expect, test } from 'bun:test';
import {
  connectFourColumnCell,
  connectFourCompanionTip,
} from '../src/connect-four-companion';

test('an immediate win outranks a block, and only the side to play sees it', () => {
  expect(connectFourCompanionTip('c4:1:', 'white')?.topic).toBe('discCenter');
  expect(connectFourCompanionTip('c4:1:00102', 'black')).toMatchObject({
    topic: 'discBlock',
    urgent: true,
  });
  expect(connectFourCompanionTip('c4:1:001020', 'white')?.topic).toBe(
    'discWin'
  );
  expect(connectFourCompanionTip('c4:1:001020', 'black')).toBeNull();
  expect(connectFourCompanionTip('c4:1:0010203', 'black')).toBeNull();
});

test('a playable fork and a drop that supports an opposing win get different tips', () => {
  expect(connectFourCompanionTip('c4:1:1121', 'white')?.topic).toBe('discFork');
  expect(connectFourCompanionTip('c4:1:0100122', 'black')?.message).toContain(
    'Column 4'
  );
});

test('distinguish a safe forcing move from an early central stack', () => {
  expect(connectFourCompanionTip('c4:1:33', 'white')?.message).toContain(
    'row 3'
  );
  expect(connectFourCompanionTip('c4:1:0605', 'white')?.message).toContain(
    'Column 1 creates a direct threat'
  );
});

test('the companion names a column the way the disc board marks it for its spotlight', () => {
  expect(connectFourColumnCell(3)).toBe('column-3');
});
