import {
  type Mutant,
  runMutations,
} from '@pkgs/property-shared-ts/mutation-runner';

const plan = 'pkgs/db-indexes-root-shared-ts/src/plan.ts';
const mutants: readonly Mutant[] = [
  {
    id: 'unique-imposter',
    file: plan,
    find: 'if (ix.isUnique || ix.isPrimary) names.add(ix.name);',
    replace: 'if (ix.isPrimary) names.add(ix.name);',
    test: 'tests/bug-unique-imposter.test.ts',
    evidence: /\(fail\).*planIndexes skips unique owned-named imposter/,
  },
  {
    id: 'ignore-usage-during-retirement',
    file: plan,
    find: "if (row.scans > recorded) return 'used';",
    replace: "if (row.scans > recorded) return 'unchanged';",
    test: 'tests/index-used-during-retirement.test.ts',
    evidence: /\(fail\).*a use observed while retiring cancels the drop/,
  },
  {
    id: 'ignore-stats-reset',
    file: plan,
    find: 'recorded === null || (meta.usageEpoch ?? null) !== row.epoch',
    replace: 'recorded === null',
    test: 'tests/stats-reset-retirement.test.ts',
    evidence: /\(fail\).*a reset that returns the counter to its baseline/,
  },
];

runMutations({ entry: import.meta, mutants });
