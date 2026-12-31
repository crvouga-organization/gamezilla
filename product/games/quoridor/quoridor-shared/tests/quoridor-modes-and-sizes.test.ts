import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  configureQuoridor,
  decodeQuoridor,
  encodeQuoridor,
  legalQuoridorActions,
  newQuoridor,
  playQuoridor,
  replayQuoridor,
} from '@product/quoridor-shared/quoridor';
import { quoridorCenter } from '@product/quoridor-shared/quoridor-config';
import {
  quoridorCell,
  quoridorCellName,
  quoridorDistance,
  quoridorGoal,
} from '@product/quoridor-shared/quoridor-geometry';
import {
  quoridorFourRules,
  quoridorHillRules,
  quoridorRules,
} from '@product/quoridor-shared/quoridor-rules';
import {
  trialAction,
  trialStart,
} from '@product/quoridor-shared/quoridor-training';
import { wallRefusal } from '@product/quoridor-shared/quoridor-walls';

test('Four-Player Quoridor starts with four pawns on edge midpoints and five walls each', () => {
  const game = newQuoridor('four');
  expect(game.size).toBe(9);
  expect(game.pawns.map((c) => quoridorCellName(c, 9))).toEqual([
    'e1',
    'a5',
    'e9',
    'i5',
  ]);
  expect(game.remaining).toEqual([5, 5, 5, 5]);
  expect(encodeQuoridor(game)).toBe('quoridor:1:four:');
  expect(decodeQuoridor('quoridor:1:four:')).toEqual(game);
});

test('Four-Player seats win on their opposite edges and not on the center hill', () => {
  const base = newQuoridor('four');
  expect(quoridorGoal(base, 0, present(quoridorCell('a9'), 'a9'))).toBe(true);
  expect(quoridorGoal(base, 0, present(quoridorCell('e5'), 'e5'))).toBe(false);
  expect(quoridorGoal(base, 1, present(quoridorCell('i1'), 'i1'))).toBe(true);
  expect(quoridorGoal(base, 1, present(quoridorCell('e9'), 'e9'))).toBe(false);
  expect(quoridorGoal(base, 2, present(quoridorCell('h1'), 'h1'))).toBe(true);
  expect(quoridorGoal(base, 3, present(quoridorCell('a9'), 'a9'))).toBe(true);
  expect(quoridorGoal(base, 3, present(quoridorCell('i1'), 'i1'))).toBe(false);
});

test('West wins by reaching column e on 5x5 Mini Four-Player', () => {
  let game = newQuoridor('four', { size: 5, walls: 2 });
  const actions = [
    'c2',
    'b3',
    'c4',
    'd3',
    'b2',
    'c3',
    'd4',
    'd2',
    'a2',
    'd3',
    'e4',
    'c2',
    'a3',
    'e3',
  ];
  for (const action of actions) {
    game = present(playQuoridor(game, action), `legal action ${action}`);
  }
  expect(game.winner).toBe(1);
  const played = quoridorFourRules.play(
    encodeQuoridor(
      replayQuoridor('four', actions.slice(0, -1), undefined, {
        size: 5,
        walls: 2,
      })
    ),
    'e3',
    '',
    []
  );
  expect(played?.winner).toBe('black');
  expect(played?.reason).toBe('opposite edge reached');
});

test('Four-Player refuses any wall that seals off West from column i', () => {
  const game = replayQuoridor('four', ['a4h', 'b5', 'a5h', 'h5'], undefined, {
    size: 9,
    walls: 5,
  });
  expect(quoridorDistance(game, 1)).toBe(7);
  const boxed = replayQuoridor('four', ['a4h', 'a6', 'a6h', 'h5']);
  expect(wallRefusal(boxed, 'a5v')).toBe('blocks-path');
});

test('Four-Player training trials initialize and solve cleanly', () => {
  const detour = trialStart('four', 'detour');
  expect(
    trialAction(detour, 'detour', encodeQuoridor(detour), 'e6h')
  ).not.toBeNull();
  const defense = trialStart('four', 'defense');
  const step1 = present(
    trialAction(defense, 'defense', encodeQuoridor(defense), 'e1h'),
    'defense block'
  );
  const step2 = present(trialAction(defense, 'defense', step1, 'd8'), 'd8');
  const step3 = present(trialAction(defense, 'defense', step2, 'd9'), 'd9');
  expect(decodeQuoridor(step3).winner).toBe(0);
});

test('5x5 Mini and 7x7 Quick start on centered edge squares and encode cleanly', () => {
  const miniClassic = newQuoridor('classic', { size: 5, walls: 4 });
  expect(miniClassic.pawns.map((c) => quoridorCellName(c, 5))).toEqual([
    'c1',
    'c5',
  ]);
  expect(miniClassic.remaining).toEqual([4, 4]);
  const encoded = encodeQuoridor(miniClassic);
  expect(encoded).toBe('quoridor:2:classic:5:4:');
  expect(decodeQuoridor(encoded)).toEqual(miniClassic);

  const quickHill = newQuoridor('hill', { size: 7, walls: 3 });
  expect(quickHill.pawns.map((c) => quoridorCellName(c, 7))).toEqual([
    'd1',
    'a4',
    'd7',
    'g4',
  ]);
  expect(quoridorCellName(quoridorCenter(7), 7)).toBe('d4');
  expect(quoridorDistance(quickHill, 0)).toBe(3);
  expect(quoridorDistance(quickHill, 1)).toBe(3);
  expect(quoridorDistance(quickHill, 2)).toBe(3);
  expect(quoridorDistance(quickHill, 3)).toBe(3);
});

test('wall boundaries respect board size on 5x5 and 7x7', () => {
  const mini = newQuoridor('classic', { size: 5, walls: 4 });
  expect(wallRefusal(mini, 'd4h')).toBeNull();
  expect(wallRefusal(mini, 'e4h')).toBe('outside');
  expect(wallRefusal(mini, 'a5h')).toBe('outside');
  expect(legalQuoridorActions(mini).filter((a) => a.length === 3)).toHaveLength(
    32
  );

  const quick = newQuoridor('classic', { size: 7, walls: 6 });
  expect(wallRefusal(quick, 'f6v')).toBeNull();
  expect(wallRefusal(quick, 'g6v')).toBe('outside');
  expect(
    legalQuoridorActions(quick).filter((a) => a.length === 3)
  ).toHaveLength(72);
});

test('configuration applies before first move, refuses after play, and persists across restart', () => {
  const initial = quoridorRules.initial();
  const mini = present(
    quoridorRules.configuration?.apply(initial, 'size:5'),
    'size:5'
  );
  const miniFourWalls = present(
    quoridorRules.configuration?.apply(mini, 'walls:4'),
    'walls:4'
  );
  expect(miniFourWalls).toBe('quoridor:2:classic:5:4:');
  expect(quoridorRules.recognizes(miniFourWalls)).toBe(true);
  expect(quoridorFourRules.recognizes(miniFourWalls)).toBe(false);
  expect(quoridorHillRules.recognizes(miniFourWalls)).toBe(false);

  const played = present(
    quoridorRules.play(miniFourWalls, 'c2', '', []),
    'first move on 5x5'
  );
  expect(configureQuoridor(played.position, 'size:7')).toBeNull();
  expect(quoridorRules.configuration?.restart(played.position)).toBe(
    'quoridor:2:classic:5:4:'
  );
});

test('zero starting walls disables wall placement immediately', () => {
  const raceOnly = newQuoridor('classic', { size: 5, walls: 0 });
  expect(wallRefusal(raceOnly, 'b2h')).toBe('no-walls');
  expect(
    legalQuoridorActions(raceOnly).every((action) => action.length === 2)
  ).toBe(true);
});
