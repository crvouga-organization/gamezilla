import { expect, test } from 'bun:test';
import { quoridorCompanionTip } from '../src/quoridor-companion';

test('compare routes, notice legal jumps and respect walls behind a pawn', () => {
  const white = (moves: string) =>
    quoridorCompanionTip('quoridor:1:classic:' + moves, 'white');
  expect(white('')?.topic).toBe('pathRace');
  expect(white('d1,e8')?.topic).toBe('pathWalls');
  const approach = 'e2,e8,e3,e7,e4,e6,e5,';
  expect(white(approach + 'e4')?.topic).toBe('pathWalls');
  expect(white(approach + 'd1v')?.message).toContain('e7');
  expect(white(approach + 'd6h')?.message).toContain('d6');
});

test('the central hill can be won or threatened by other seats', () => {
  const near = 'quoridor:1:hill:e2,b5,e8,h5,e3,c5,e7,g5,e4,d5,e6,f5';
  expect(quoridorCompanionTip(near, 'white')?.topic).toBe('pathWin');
  expect(quoridorCompanionTip(near + ',e3', 'black')?.topic).toBe('pathWin');
  expect(quoridorCompanionTip(near + ',e3,c5', 'red')?.topic).toBe('pathWin');
  expect(quoridorCompanionTip(near + ',e3,c5,e7', 'blue')?.topic).toBe(
    'pathWin'
  );
  expect(quoridorCompanionTip(near + ',e3,c5,e7,a1v', 'white')).toMatchObject({
    topic: 'pathBlock',
    urgent: true,
  });
});
