import { expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { acceptFleet, randomFleet } from '../src/battleship-fleet';
import {
  readBattleshipPosition,
  untargetedCells,
} from '../src/battleship-position';
import {
  battleshipRules,
  canProposeBattleshipShot,
  resolveBattleshipShot,
} from '../src/battleship-rules';

const fleet =
  'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h';
const start = 'bs:3:salvo-notouch:';
test('spacing includes diagonal contact and applies to generated fleets', () => {
  for (const bow of ['f2', 'a2']) {
    const touching = fleet.replace('a3', bow);
    expect(acceptFleet(touching)).toBe(touching);
    expect(acceptFleet(touching, start)).toBeNull();
  }
  for (let i = 0; i < 32; i++) {
    const setup = randomFleet(() => i / 32, start);
    expect(acceptFleet(setup, start)).toBe(setup);
  }
});
function play(position: string, proposal: string) {
  const action = present(
    resolveBattleshipShot(position, proposal, { white: fleet, black: fleet }),
    'shot'
  );
  return present(battleshipRules.play(position, action, '', []), 'move')
    .position;
}
test('a salvo resolves simultaneously, then a wreck clears water without extra shots', () => {
  const first = play(start, 'salvo/a9+b9+a10+j10+i10');
  const next = play(first, 'salvo/j1+j2+j3+j4');
  const board = present(readBattleshipPosition(next), 'replay');
  expect(board.shots.white).toHaveLength(5);
  expect(untargetedCells(board)).toHaveLength(89);
  expect(canProposeBattleshipShot(next, 'salvo/c8+d8+e8+f8+g8')).toBe(false);
  expect(canProposeBattleshipShot(next, 'salvo/d8+e8+f8+g8+h8')).toBe(true);
});

test('no-touch replays require the wreck and refuse shots in its buffer', () => {
  const hit = 'bs:3:streak-notouch:streak-notouch/single/a9:hit';
  const sink = hit + ',streak-notouch/single/b9:sunk:destroyer';
  expect(readBattleshipPosition(sink)).toBeNull();
  const wreck = sink + ':a9+b9';
  expect(readBattleshipPosition(wreck)).not.toBeNull();
  expect(
    readBattleshipPosition(wreck + ',streak-notouch/single/c8:miss')
  ).toBeNull();
});
