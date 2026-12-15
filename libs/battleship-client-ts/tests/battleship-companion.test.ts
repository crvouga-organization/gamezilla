import { expect, test } from 'bun:test';
import { encodeBattleshipPosition } from '@libs/battleship-shared-ts/battleship-position';
import { battleshipCompanionTip } from '../src/battleship-companion';

function study(...actions: string[]) {
  return battleshipCompanionTip(encodeBattleshipPosition(actions), 'white');
}

test('use only our public hits and stop following a sunk ship', () => {
  expect(study('a1:miss', 'a1:hit')?.topic).toBe('fleetSearch');
  const one = ['a1:hit', 'd1:miss'];
  expect(study(...one)?.topic).toBe('fleetHit');
  expect(study(...one, 'b1:hit', 'd2:miss')?.message).toContain('C1');
  const sunk = [...one, 'b1:sunk:destroyer:a1+b1', 'd2:miss'];
  expect(study(...sunk)?.topic).toBe('fleetSunk');
  expect(study(...sunk, 'j9:miss', 'e3:miss')?.message).toContain(
    'possible ship placements'
  );
  expect(
    study(...sunk, 'j9:miss', 'e3:miss', 'a3:miss', 'e4:miss')?.message
  ).toContain('3 squares');
});
