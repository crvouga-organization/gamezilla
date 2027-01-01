import {
  type Mutant,
  runMutations,
  type ScriptedCampaign,
} from '@platform/property-shared/mutation-runner';

const known = 'platform/sync-engine/sync-engine-server/src/known-mutations.ts';
const replay =
  'platform/sync-engine/sync-engine-server/src/replay-mutation-engine.ts';
const verdict =
  'platform/sync-engine/sync-engine-server/src/stored-replay-verdict.ts';
const test = 'tests/known-mutations.test.ts';

const mutants: readonly Mutant[] = [
  {
    id: 'an-old-change-is-not-looked-up',
    file: replay,
    find: 'AND keys LIKE ${keyLike}',
    replace: 'AND FALSE',
    test,
    evidence: /\(fail\) a change sent again 8 days later is saved only once/,
  },
  {
    id: 'a-known-change-has-no-verdict',
    file: verdict,
    find: 'if (stored === undefined && (await isSettledMutation(tx, mutation, nowMs)))',
    replace: 'if (false)',
    test,
    evidence: /\(fail\) a change sent again 8 days later is saved only once/,
  },
  {
    id: 'a-change-from-the-future-counts-as-new',
    file: known,
    find: 'return !(ageMs >= -CLOCK_SLACK_MS && ageMs <= DAY_MS);',
    replace: 'return !(ageMs <= DAY_MS);',
    test,
    evidence:
      /\(fail\) only a change that claims to be from the last day skips the lookup/,
  },
  {
    id: 'a-receipt-is-forgotten-before-the-date-of-its-change',
    file: known,
    find: '            AND a.updated_at <= ${cutoff}\n',
    replace: '',
    test,
    evidence:
      /\(fail\) a phone whose clock is six days ahead cannot save a change twice/,
  },
  {
    id: 'receipts-are-kept-for-years',
    file: known,
    find: 'const isAhead = claimedMs > nowMs && claimedMs <= latestMs;',
    replace: 'const isAhead = claimedMs > nowMs;',
    test,
    evidence: /\(fail\) a phone whose clock is years ahead does not keep/,
  },
  {
    id: 'a-receipt-shrinks-a-day-early',
    file: known,
    find: 'export const RECEIPT_KEPT_MS = 7 * DAY_MS;',
    replace: 'export const RECEIPT_KEPT_MS = 6 * DAY_MS;',
    test,
    evidence: /\(fail\) a change sent again 6 days later is saved only once/,
  },
  {
    id: 'the-current-month-is-not-read',
    file: known,
    find: 'knownRowId(monthsBefore(nowMs, months), clientId)',
    replace: 'knownRowId(monthsBefore(nowMs, months + 1), clientId)',
    test,
    evidence: /\(fail\) a change is recognised by its whole mark/,
  },
  {
    id: 'the-oldest-month-is-not-read',
    file: known,
    find: 'const looked = MONTHS_KNOWN + 1;',
    replace: 'const looked = MONTHS_KNOWN;',
    test,
    evidence:
      /\(fail\) a change is known until the end of the thirteenth month/,
  },
  {
    id: 'the-oldest-month-is-forgotten-too-early',
    file: known,
    find: 'const oldestKept = monthsBefore(nowMs, MONTHS_KNOWN);',
    replace: 'const oldestKept = monthsBefore(nowMs, MONTHS_KNOWN - 1);',
    test,
    evidence:
      /\(fail\) a change is known until the end of the thirteenth month/,
  },
  {
    id: 'a-mark-is-found-inside-its-neighbours',
    file: known,
    find: 'keys.startsWith(key, index * KEY_LENGTH)',
    replace: 'keys.includes(key)',
    test,
    evidence: /\(fail\) a change is recognised by its whole mark/,
  },
  {
    id: 'a-refused-change-counts-as-saved',
    file: known,
    find: "    if (status === 'rejected') continue;\n",
    replace: '',
    test,
    evidence: /\(fail\) a refused change is judged anew/,
  },
  {
    id: 'the-refusal-outlives-its-receipt',
    file: known,
    find: '    await forgetRefusals(tx, receipts);\n',
    replace: '',
    test,
    evidence: /\(fail\) a refused change is judged anew/,
  },
  {
    id: 'a-later-mark-replaces-the-earlier-ones',
    file: known,
    find: 'SET keys = sync_engine_known_mutations.keys || excluded.keys,',
    replace: 'SET keys = excluded.keys,',
    test,
    evidence: /\(fail\) changes are marked in the month they were saved/,
  },
  {
    id: 'a-change-is-marked-in-the-month-of-the-clean-up',
    file: known,
    find: 'knownRowId(monthOf(Date.parse(created_at)), client_id)',
    replace: 'knownRowId(monthOf(Date.parse(nowIso)), client_id)',
    test,
    evidence: /\(fail\) changes are marked in the month they were saved/,
  },
  {
    id: 'a-device-is-remembered-without-limit',
    file: known,
    find: '< ${KEY_LENGTH * CHANGES_KNOWN_PER_MONTH}',
    replace: '< ${2 * KEY_LENGTH * CHANGES_KNOWN_PER_MONTH}',
    test,
    evidence: /\(fail\) a device that saves without end is remembered up to/,
  },
];

export const campaign = {
  entry: import.meta,
  mutants,
  poolId: 'sync-engine-server-ts',
} satisfies ScriptedCampaign;
runMutations(campaign);
