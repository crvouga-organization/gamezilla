import { expect, test } from 'bun:test';
import {
  PRESETS,
  setupBoard,
} from '@libs/battleship-shared-ts/battleship-board';
import { chooseBattleshipShot } from '@libs/battleship-shared-ts/battleship-bot';
import {
  acceptFleet,
  fallbackFleet,
  randomFleet,
} from '@libs/battleship-shared-ts/battleship-fleet';
import { battleshipGameShared } from '@libs/battleship-shared-ts/battleship-game';
import {
  decodeBattleshipPosition,
  replayBattleship,
} from '@libs/battleship-shared-ts/battleship-position';
import {
  resolveBattleshipShot,
  battleshipRules as rules,
} from '@libs/battleship-shared-ts/battleship-rules';
import {
  isNoTouchPosition,
  radarArea,
  radarContacts,
} from '@libs/battleship-shared-ts/battleship-spacing';
import { present } from '@pkgs/assert-root-shared-ts/present';

const config = present(rules.configuration, 'configuration');
function start(...choices: string[]) {
  return choices.reduce(
    (position, choice) => present(config.apply(position, choice), choice),
    'bs:1:'
  );
}
test('host edits retain firing rules, enforce hull limits and preserve legacy records', () => {
  expect(start('board=' + PRESETS.classic)).toBe('bs:1:');
  expect(start('salvo', 'size=8', 'hull1=2', 'hull3=0')).toBe(
    'bs:4:8.54211!salvo:'
  );
  expect(isNoTouchPosition(start('board=' + PRESETS.russian))).toBe(true);
  for (const invalid of [
    'size=8=10',
    'size=9',
    'hull1=0',
    'hull2=4',
    'board=10.23',
    'board=12.55',
  ]) {
    expect(config.apply(start('board=8.1'), invalid)).toBeNull();
  }
});
test('the active grid bounds both the shot and the radar footprint', () => {
  const quick = start('board=' + PRESETS.quick);
  const fleet = fallbackFleet(setupBoard(quick));
  expect(
    resolveBattleshipShot(quick, 'i1', { white: fleet, black: fleet })
  ).toBeNull();
  expect(radarArea('h8', decodeBattleshipPosition(quick).mode)).toHaveLength(4);
  expect(radarContacts([{ cells: ['l12', 'k12'] }], 'l12')).toBe(2);
  expect(
    rules.recognizes('bs:4:8.432!classic:8.432!classic/single/i1:miss')
  ).toBe(false);
});
for (const key of [
  PRESETS.quick,
  PRESETS.russian,
  PRESETS.armada,
  '8.54332221111',
  '8.1',
]) {
  test('complete and replay a Salvo game on ' + key, () => {
    let position = start('board=' + key, 'no-touch', 'salvo');
    const board = setupBoard(position);
    expect(rules.legal(start('board=' + key))).toHaveLength(board.size ** 2);
    const white = fallbackFleet(board);
    const black = randomFleet(() => 0.39, position);
    expect(acceptFleet(white, position)).toBe(white);
    expect(acceptFleet(black, position)).toBe(black);
    for (let i = 0; i < 2 * board.cells.length; i++) {
      const request = chooseBattleshipShot(position, 'hard', () => 0.23);
      const action = present(
        resolveBattleshipShot(
          position,
          present(request, 'proposal'),
          { white, black },
          'reveal-on-victory'
        ),
        'shot'
      );
      const next = present(rules.play(position, action, '', []), 'turn');
      position = next.position;
      if (next.winner) break;
    }
    const end = decodeBattleshipPosition(position);
    expect(end.winner).not.toBeNull();
    expect(replayBattleship(end.actions, end.mode)).toEqual(end);
  });
}

test('each public queue starts at a recognized position with a legal private fleet', () => {
  for (const preset of battleshipGameShared.capabilities.matchmaking.presets) {
    const position = preset.position;
    expect(rules.recognizes(position)).toBe(true);
    const setup = randomFleet(() => 0.55, position);
    expect(acceptFleet(setup, position)).toBe(setup);
  }
});
