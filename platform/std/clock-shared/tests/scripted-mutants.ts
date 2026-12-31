import {
  type Mutant,
  runMutations,
} from '@platform/property-shared/mutation-runner';

const BEAT = {
  file: 'platform/std/clock-shared/src/display-beat.ts',
  test: 'tests/display-beat.test.ts',
};

const mutants: readonly Mutant[] = [
  {
    ...BEAT,
    id: 'believe-every-told-refresh-time',
    evidence: /\(fail\) refreshes told in whole milliseconds/,
    find: 'expected + off * PULL',
    replace: 'frameAt',
  },
  {
    ...BEAT,
    id: 'let-the-beat-jump',
    evidence: /\(fail\) a better guess of when refreshes happen/,
    find: 'return this.offsetMs + off * PULL;',
    replace: 'return offsetMs;',
  },
  {
    ...BEAT,
    id: 'take-a-left-out-refresh-for-a-slower-display',
    evidence: /\(fail\) a page that leaves out every third refresh/,
    find: 'Math.max(1, Math.round(gapMs / this.everyMs))',
    replace: '1',
  },
];

export const clockCampaign = { entry: import.meta, mutants };
runMutations(clockCampaign);

export const poolId = 'clock-shared-ts';
