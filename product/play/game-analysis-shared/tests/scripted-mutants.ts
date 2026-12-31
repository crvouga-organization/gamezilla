import {
  type Mutant,
  runMutations,
  type ScriptedCampaign,
} from '@platform/property-shared/mutation-runner';

const agreement = {
  test: 'tests/engine-agreement.test.ts',
  file: 'product/play/game-analysis-shared/src/engine-agreement.ts',
};
const mutants: readonly Mutant[] = [
  {
    ...agreement,
    id: 'judge-forced-moves',
    find: 'if (move.book || move.second === null) return null;',
    replace: 'if (move.book) return null;',
    evidence: /\(fail\).*the only legal move/,
  },
  {
    ...agreement,
    id: 'judge-one-match',
    find: 'if (latestFirst.length < FEWEST_GAMES) return null;',
    replace: '',
    evidence: /\(fail\).*four matches are not enough/,
  },
  {
    ...agreement,
    id: 'ignore-the-rating',
    find: 'const strength = (rating - 1_800) / 1_000;',
    replace: 'const strength = 0;',
    evidence: /\(fail\).*stand out less for a stronger person/,
  },
];
export const campaign = {
  poolId: 'game-analysis-shared-ts',
  entry: import.meta,
  mutants,
} satisfies ScriptedCampaign;
runMutations(campaign);
