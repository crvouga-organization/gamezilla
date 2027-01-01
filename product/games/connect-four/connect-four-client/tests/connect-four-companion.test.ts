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

test('Pop Out advice finds winning pops for either side and still keeps quiet for spectators', () => {
  for (const tag of ['p71', 'p82', 'p73']) {
    const before = 'c4:2:' + tag + ':2,0,0,1,1,4,3,3,3,5,2';
    expect(connectFourCompanionTip(before, 'black')).toMatchObject({
      topic: 'discBlock',
      urgent: true,
      cells: ['column-3'],
    });
    expect(connectFourCompanionTip(before, 'black')?.message).toContain(
      'popping column 4'
    );
    expect(connectFourCompanionTip(before, 'white')).toBeNull();
    expect(connectFourCompanionTip(before + ',6', 'white')).toMatchObject({
      topic: 'discWin',
      urgent: true,
    });
    expect(connectFourCompanionTip(before + ',6', 'white')?.message).toContain(
      'pop'
    );
  }
});

test('Pop Out distinguishes drops from pops and respects the last move of the round', () => {
  expect(
    connectFourCompanionTip('c4:2:p71:0,6,1,6,2', 'black')?.message
  ).toContain('dropping in column 4');
  expect(connectFourCompanionTip('c4:2:p71:0,6,1,6,2,6', 'white')?.topic).toBe(
    'discWin'
  );
  const last = 'c4:2:p72:' + '0,1,p0,p1,'.repeat(19) + '0,6,1,6,2,5,6';
  expect(connectFourCompanionTip(last, 'black')?.topic).toBe('discBuild');
  expect(connectFourCompanionTip(last, 'black')?.message).toContain(
    'Last move'
  );
});
