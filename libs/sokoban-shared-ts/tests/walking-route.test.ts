import { expect, test } from 'bun:test';
import { walkingRoute } from '@libs/sokoban-shared-ts/sokoban-position';

test('walkingRoute finds shortest open routes, returns empty when blocked or already there, and validates width', () => {
  const rows = ['#####', '#   #', '# # #', '#   #', '#####'];
  const width = 5;
  const cells = rows.join('');
  const open = (index: number) => cells[index] === ' ';

  expect(walkingRoute(width, 6, 6, open)).toEqual([]);
  expect(walkingRoute(width, 6, 18, open)).toEqual([
    'down',
    'down',
    'right',
    'right',
  ]);

  const sealed = ['#####', '# # #', '#####'].join('');
  expect(walkingRoute(width, 6, 8, (index) => sealed[index] === ' ')).toEqual(
    []
  );

  expect(walkingRoute(3, 0, 2, (index) => index >= 0 && index < 3)).toEqual([
    'right',
    'right',
  ]);
  expect(() => walkingRoute(0, 0, 1, () => true)).toThrow();
});
