import {
  type Mutant,
  runMutations,
  type ScriptedCampaign,
} from '@platform/property-shared/mutation-runner';

const file =
  'product/games/connect-four/connect-four-shared/src/connect-four.ts';
const test = 'tests/variant-replay.property.test.ts';
const evidence = /\(fail\) variant histories preserve independent gravity/;
export const scoring = {
  id: 'award-opponent-point',
  file,
  test,
  evidence,
  find: 'if (winner === 2) return [scores[0], scores[1] + 1];',
  replace: 'if (winner === 2) return [scores[0] + 1, scores[1]];',
};
const mutants: readonly Mutant[] = [
  scoring,
  {
    id: 'permit-out-of-turn-drop',
    file,
    test,
    evidence,
    find: 'if (game.result !== 0 || player !== game.turn) return null;',
    replace: 'if (game.result !== 0) return null;',
  },
  {
    id: 'permit-opponent-pop',
    file,
    test,
    evidence,
    find: 'return game.board[column] === player;',
    replace: 'return game.board[column] !== 0;',
  },
  {
    id: 'skip-next-round-rotation',
    file,
    test,
    evidence,
    find: 'turn: nextRound % 2 === 1 ? 1 : 2,',
    replace: 'turn: 1,',
  },
  {
    id: 'miss-descending-diagonal',
    file,
    test,
    evidence,
    find: '[1, -1],',
    replace: '',
  },
  {
    id: 'continue-after-series-win',
    file,
    test,
    evidence,
    find: 'scores[0] >= game.config.targetWins',
    replace: 'scores[0] > game.config.targetWins',
  },
];

export const campaign = {
  poolId: 'connect-four-shared-ts',
  entry: import.meta,
  mutants,
} satisfies ScriptedCampaign;
runMutations(campaign);
