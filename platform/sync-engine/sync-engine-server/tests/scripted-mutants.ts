import {
  type Mutant,
  runMutations,
  type ScriptedCampaign,
} from '@platform/property-shared/mutation-runner';

const claim =
  'platform/sync-engine/sync-engine-server/src/claim-applied-mutation.ts';
const known = 'platform/sync-engine/sync-engine-server/src/known-mutations.ts';
const replay =
  'platform/sync-engine/sync-engine-server/src/replay-mutation-engine.ts';
const route =
  'platform/sync-engine/sync-engine-server/src/sync-app-mutations-route.ts';
const verdict =
  'platform/sync-engine/sync-engine-server/src/stored-replay-verdict.ts';
const test = 'tests/known-mutations.test.ts';
const accountScopeTest = 'tests/known-mutations-account-scope.test.ts';
const hostileTest = 'tests/hostile-client-id-replay.test.ts';

const mutants: readonly Mutant[] = [
  {
    id: 'known-returns-unrelated-buckets',
    file: known,
    find: 'WHERE k.keys LIKE ${knownKeyLikePattern(mutation.id)}',
    replace: '',
    test: accountScopeTest,
    evidence: /\(fail\) a fresh change after a year of play/,
  },
  {
    id: 'claim-returns-unrelated-buckets',
    file: claim,
    find: 'WHERE k.keys LIKE ${knownKeyLikePattern(mutation.id)}',
    replace: '',
    test: accountScopeTest,
    evidence: /\(fail\) a fresh change after a year of play/,
  },
  {
    id: 'pruning-drops-account-mark',
    file: known,
    find: '[client_id, accountScopeId(account_id)]',
    replace: '[client_id]',
    test: accountScopeTest,
    evidence: /\(fail\) claimAppliedInTxn blocks cross-device replay/,
  },
  {
    id: 'stale-account-hint-is-retained',
    file: claim,
    find: 'SET client_id = ${auth.deviceId}, account_id = ${auth.accountId}',
    replace: 'SET client_id = ${auth.deviceId}',
    test: accountScopeTest,
    evidence:
      /\(fail\) startClaimInTxn recognizes acct:<accountId> on stale hints/,
  },
  {
    id: 'an-old-change-is-not-looked-up',
    file: claim,
    find: 'WHERE k.keys LIKE ${keyLike}',
    replace: 'WHERE FALSE',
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
    file: 'platform/sync-engine/sync-engine-server/src/known-mutation-buckets.ts',
    find: 'const month = monthsBefore(nowMs, months);',
    replace: 'const month = monthsBefore(nowMs, months + 1);',
    test,
    evidence: /\(fail\) a change is recognised by its whole mark/,
  },
  {
    id: 'the-oldest-month-is-not-read',
    file: 'platform/sync-engine/sync-engine-server/src/known-mutation-buckets.ts',
    find: 'const looked = MONTHS_KNOWN + 1;',
    replace: 'const looked = MONTHS_KNOWN;',
    test,
    evidence:
      /\(fail\) a change is known until the end of the thirteenth month/,
  },
  {
    id: 'the-oldest-month-is-forgotten-too-early',
    file: known,
    find: 'const oldestKept = monthsBefore(nowMs, MONTHS_KNOWN);\n  const forgotten =',
    replace:
      'const oldestKept = monthsBefore(nowMs, MONTHS_KNOWN - 1);\n  const forgotten =',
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
    find: 'const month = monthOf(createdMs);',
    replace: 'const month = monthOf(Date.parse(nowIso));',
    test,
    evidence: /\(fail\) changes are marked in the month they were saved/,
  },
  {
    id: 'a-device-is-remembered-without-limit',
    file: known,
    find: '<= ${MAX_KEYS_LENGTH}',
    replace: '<= ${2 * MAX_KEYS_LENGTH}',
    test,
    evidence:
      /\(fail\) a device that saves without end spills into overflow buckets/,
  },
  {
    id: 'batch-ignores-remaining-bucket-cap',
    file: known,
    find: 'LENGTH(sync_engine_known_mutations.keys) + LENGTH(excluded.keys)',
    replace: 'LENGTH(sync_engine_known_mutations.keys)',
    test,
    evidence: /\(fail\) a batch straddling the bucket cap splits cleanly/,
  },
  {
    id: 'overflow-bucket-is-not-read',
    file: known,
    find: "const BUCKET_IDS = sql`m.p || sc.scope, m.p || sc.scope || '#1', m.p || sc.scope || '#2', m.p || sc.scope || '#3'`;",
    replace: 'const BUCKET_IDS = sql`m.p || sc.scope`;',
    test,
    evidence: /\(fail\) overflow buckets stay known until the end of/,
  },
  {
    id: 'overflow-bucket-is-not-written',
    file: known,
    find: 'bucket < MAX_KNOWN_BUCKETS_PER_MONTH && offset < group.entries.length;',
    replace: 'bucket < 1 && offset < group.entries.length;',
    test,
    evidence:
      /\(fail\) a device that saves without end spills into overflow buckets/,
  },
  {
    id: 'pinned-receipts-are-dropped',
    file: known,
    find: 'await pinUnrememberedReceipts(tx, receipts, pinnedIds, nowIso);',
    replace: 'void pinnedIds;',
    test,
    evidence: /\(fail\) a device that fills all monthly buckets pins/,
  },
  {
    id: 'pinned-receipts-starve-others',
    file: known,
    find: 'receipt.created_at,\n        nowIso,\n        receipt.deleted_at,',
    replace:
      'receipt.created_at,\n        receipt.created_at,\n        receipt.deleted_at,',
    test,
    evidence: /\(fail\) a device that fills all monthly buckets pins/,
  },
  {
    id: 'cold-claim-trusts-submitted-device',
    file: claim,
    find: 'clientId: auth.deviceId,\n      accountId: auth.accountId,',
    replace: 'clientId: args.m.clientId,\n      accountId: auth.accountId,',
    test: hostileTest,
    evidence: /\(fail\) Attack A2: forged clientId cannot poison/,
  },
  {
    id: 'forged-client-id-bypasses-claim',
    file: claim,
    find: 'if (claimClientId === auth.deviceId && claimAccountId === auth.accountId)\n      return claimed;',
    replace: 'return claimed;',
    test: hostileTest,
    evidence: /\(fail\) Attack A4: stale resolveAuthHint deviceId/,
  },
  {
    id: 'account-scope-bucket-is-not-looked-up',
    file: known,
    find: 'UNION ALL SELECT CAST(${accountScopeId(accountId)} AS text)',
    replace: '',
    test: accountScopeTest,
    evidence: /\(fail\) isSettledMutation recognizes acct:<accountId> buckets/,
  },
  {
    id: 'stale-hint-account-id-bypasses-claim',
    file: claim,
    find: 'if (claimClientId === auth.deviceId && claimAccountId === auth.accountId)\n      return claimed;',
    replace: 'if (claimClientId === auth.deviceId) return claimed;',
    test: accountScopeTest,
    evidence: /\(fail\) startClaimInTxn recognizes acct:<accountId>/,
  },
  {
    id: 'claim-drops-account-id-in-settled-fallback',
    file: claim,
    find: '{ id: args.m.id, clientId: args.clientId, accountId },',
    replace: '{ id: args.m.id, clientId: args.clientId },',
    test: accountScopeTest,
    evidence: /\(fail\) claimAppliedInTxn blocks cross-device replay/,
  },
  {
    id: 'forged-client-id-skips-known-check',
    file: claim,
    find: 'if (alreadyKnown) {',
    replace: 'if (false) {',
    test: hostileTest,
    evidence: /\(fail\) Attack A5: stale device hint/,
  },
  {
    id: 'forged-client-id-poisoned-rejection',
    file: replay,
    find: '${args.deps.auth.deviceId},\n        ${args.failure.code},',
    replace: '${args.m.clientId},\n        ${args.failure.code},',
    test: hostileTest,
    evidence: /\(fail\) Attack A2: forged clientId cannot poison/,
  },
  {
    id: 'forged-client-id-bypasses-single-tx-rollback',
    file: route,
    find: 'error.mutation,\n    error.auth',
    replace:
      'error.mutation,\n    { deviceId: error.mutation.clientId, accountId: null }',
    test: hostileTest,
    evidence: /\(fail\) Attack A: forged clientId cannot replay/,
  },
];

export const campaign = {
  entry: import.meta,
  mutants,
  poolId: 'sync-engine-server-ts',
} satisfies ScriptedCampaign;
runMutations(campaign);
