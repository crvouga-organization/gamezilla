import { expect, test } from 'bun:test';
import { densityGuide } from '@product/battleship-client/battleship-companion';
import { shotGridCells } from '@product/battleship-client/battleship-grid-cells';
import { PRESETS } from '@product/battleship-shared/battleship-board';
import {
  decodeBattleshipPosition,
  encodeBattleshipPosition,
} from '@product/battleship-shared/battleship-position';
import type { BattleMode } from '@product/battleship-shared/battleship-salvo';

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

function isolatedCorner(mode?: BattleMode) {
  const actions = ['b1', 'j10', 'a2', 'j9'].map((cell) =>
    mode ? `${mode}/single/${cell}:miss` : `${cell}:miss`
  );
  const battle = decodeBattleshipPosition(
    encodeBattleshipPosition(actions, mode)
  );
  const cells = shotGridCells({
    mode,
    shots: battle.shots.white,
    interactive: true,
    aiming: null,
  });
  return densityGuide(battle)
    .decorate(cells)
    .find((cell) => cell.id === 'a1');
}

test('an isolated corner stays playable but is only a likely spot for a one-cell boat', () => {
  const classic = isolatedCorner();
  expect(classic?.label).toBe('Fire at A1, no remaining ship fits here');
  expect(classic?.enabled).toBe(true);
  expect(classic?.density).toBeUndefined();
  const smallBoats = isolatedCorner(`${PRESETS.russian}!classic`);
  expect(smallBoats?.label).toContain('likely ship spot');
  expect(smallBoats?.density).toBeGreaterThan(0);
});
