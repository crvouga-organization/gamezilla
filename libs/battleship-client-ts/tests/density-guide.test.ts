import { expect, test } from 'bun:test';
import { densityGuide } from '@libs/battleship-client-ts/battleship-companion';
import { shotGridCells } from '@libs/battleship-client-ts/battleship-grid-cells';
import { decodeBattleshipPosition } from '@libs/battleship-shared-ts/battleship-position';

test('density highlights open lanes without overwriting shot results', () => {
  const battle = decodeBattleshipPosition('bs:1:a1:miss,a2:miss');
  const cells = shotGridCells({
    shots: battle.shots.white,
    interactive: true,
    aiming: null,
  });
  const guide = densityGuide(battle);
  const grid = guide.decorate(cells);
  expect(guide.hint).toContain('alternating squares');
  expect(grid[0]).toEqual(cells[0]);
  expect(grid.find((cell) => cell.id === 'e5')?.density).toBe(4);
  expect(grid.find((cell) => cell.id === 'j10')?.density).toBeLessThan(4);
});
