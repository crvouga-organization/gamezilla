import {
  type Mutant,
  runMutations,
  type ScriptedCampaign,
} from '@platform/property-shared/mutation-runner';

const file = 'product/auth/auth-shared/src/sign-in-pending-parse.ts';
const test = 'tests/sign-in-return.test.ts';
const mutants: readonly Mutant[] = [
  {
    file,
    test,
    id: 'future-marker',
    find: 'age >= 0 && age <= SIGN_IN_PENDING_TTL_MS',
    replace: 'age <= SIGN_IN_PENDING_TTL_MS',
    evidence: /\(fail\) .*pending authentication/,
  },
  {
    file,
    test,
    id: 'off-by-one-expiry',
    find: 'age <= SIGN_IN_PENDING_TTL_MS',
    replace: 'age < SIGN_IN_PENDING_TTL_MS',
    evidence: /\(fail\) .*pending authentication/,
  },
  {
    file,
    test,
    id: 'escape-local-route',
    find: "!trimmed.startsWith('/') || ",
    replace: '',
    evidence: /\(fail\) .*return paths/,
  },
  {
    file,
    test,
    id: 'loop-back-to-callback',
    find: "if (path.replace(/\\/+$/, '').endsWith('/sso-callback')) return undefined;",
    replace: '',
    evidence: /\(fail\) .*return paths/,
  },
];
export const campaign = {
  poolId: 'auth-shared-ts',
  entry: import.meta,
  mutants,
} satisfies ScriptedCampaign;
runMutations(campaign);
