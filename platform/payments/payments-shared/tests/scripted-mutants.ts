import {
  type Mutant,
  runMutations,
  type ScriptedCampaign,
} from '@platform/property-shared/mutation-runner';

const file = 'platform/payments/payments-shared/src/precedence.ts';
const test = 'tests/precedence.test.ts';
const mutants: readonly Mutant[] = [
  {
    file,
    test,
    id: 'invert-priority',
    find: 'return byRank > 0;',
    replace: 'return byRank < 0;',
    evidence: /\(fail\) .*paid outranks/,
  },
  {
    file,
    test,
    id: 'early-expiry',
    find: 'at.nowMs <= runsOut',
    replace: 'at.nowMs < runsOut',
    evidence: /\(fail\) .*delinquent and ended/,
  },
  {
    file,
    test,
    id: 'extend-grace',
    find: 'return periodEndMs + graceMs;',
    replace: 'return periodEndMs + graceMs + 1;',
    evidence: /\(fail\) .*delinquent and ended/,
  },
  {
    file,
    test,
    id: 'ignore-confirmation',
    find: 'earliest([unsyncedAfter, unverifiedAfter, periodAfter])',
    replace: 'earliest([unverifiedAfter, periodAfter])',
    evidence: /\(fail\) .*nothing grants once/,
  },
];
export const campaign = {
  poolId: 'billing-root-shared-ts',
  entry: import.meta,
  mutants,
} satisfies ScriptedCampaign;
runMutations(campaign);
