import { expect, test } from 'bun:test';
import { playPolicy } from '../src/game-screen/index';

const tasks = [
  'play',
  'result',
  'record',
  'study',
  'match',
  'practice',
  'puzzle',
  'lesson',
] as const;
const subjects = [
  undefined,
  'new-game',
  'chess',
  'hearts',
  'connect-four',
  'word-tiles',
  'word-tiles-3',
  'word-tiles-4',
  'light-cycles',
  'light-cycles-3',
  'light-cycles-4',
  'battleship',
];
function atTheBoard(task: string): boolean {
  return task === 'play' || task === 'record' || task === 'result';
}
function spacingFor(
  task: string,
  game: string | undefined
): 'narrow' | 'narrowest' | undefined {
  if (task === 'lesson') return 'narrow';
  const compact =
    game !== undefined && /^(connect-four|word-tiles|light-cycles)/.test(game);
  return atTheBoard(task) && compact ? 'narrowest' : undefined;
}
function headingRoomFor(
  task: string,
  game: string | undefined
): 'short' | undefined {
  const contest = atTheBoard(task) || task === 'match';
  return contest && game === 'battleship' ? 'short' : undefined;
}
for (const task of tasks) {
  test('game presentation for ' + task, () => {
    for (const game of subjects) {
      const plan = playPolicy(task, game);
      expect(plan.retain).toBe(['study', 'puzzle', 'lesson'].includes(task));
      expect(plan.spacing).toBe(spacingFor(task, game));
      expect(plan.headingRoom).toBe(headingRoomFor(task, game));
      expect(playPolicy(task, game)).toEqual(plan);
    }
  });
}

import { playfieldPlan } from '../src/game-board-stage/index';

test('only square playfields are constrained to a square', () => {
  expect(playfieldPlan('square-grid')).toEqual({
    fit: 'square',
    workspace: false,
  });
  for (const field of [undefined, 'arena'] as const)
    expect(playfieldPlan(field)).toEqual({ fit: undefined, workspace: false });
  for (const field of [
    'card-table',
    'board-and-rack',
    'board-and-reserves',
    'puzzle',
  ] as const) {
    expect(playfieldPlan(field)).toEqual({ fit: undefined, workspace: true });
  }
});
