import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { newQuoridor } from '@product/quoridor-shared/quoridor';
import { evaluateQuoridor } from '@product/quoridor-shared/quoridor-bot';
import { quoridorCompanionTip, quoridorHint } from '../src/quoridor-companion';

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

test('wall clues name the same four squares for both directions at the edge of every board', () => {
  for (const [size, cells] of [
    [5, ['d4', 'e4', 'd5', 'e5']],
    [7, ['f6', 'g6', 'f7', 'g7']],
    [9, ['h8', 'i8', 'h9', 'i9']],
  ] as const) {
    for (const mode of ['classic', 'four', 'hill'] as const) {
      const game = newQuoridor(mode, { size });
      const choices = evaluateQuoridor(game, false);
      for (const direction of ['h', 'v']) {
        const action = cells[0] + direction;
        const best = present(
          choices.find((choice) => choice.action === action),
          'edge wall'
        );
        const hint = quoridorHint(
          game,
          [best, ...choices.filter((choice) => choice !== best)],
          {
            label: action,
            reason: 'Block the route.',
          }
        );
        expect(hint.steps[1]).toEqual({
          message: `Center a wall where ${cells[0]}, ${cells[1]}, ${cells[2]} and ${cells[3]} meet. Horizontal or vertical?`,
          cells,
        });
        expect(hint.steps[2]?.cells).toEqual([
          cells[0],
          direction === 'h' ? cells[1] : cells[2],
        ]);
      }
    }
  }
});
