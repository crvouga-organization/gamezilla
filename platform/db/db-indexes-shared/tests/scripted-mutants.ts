import {
  type Mutant,
  runMutations,
  type ScriptedCampaign,
} from '@platform/property-shared/mutation-runner';

const plan = 'platform/db/db-indexes-shared/src/plan.ts';
const dropSafety = 'platform/db/db-indexes-shared/src/drop-safety.ts';
const redundancy = 'platform/db/db-indexes-shared/src/redundancy.ts';
const reconcile = 'platform/db/db-indexes-shared/src/reconcile.ts';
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
  {
    id: 'orphan-plan-lease',
    file: reconcile,
    find: 'if (held) await args.db.releaseReconcileLease(lease.owner);',
    replace: 'if (!held) await args.db.releaseReconcileLease(lease.owner);',
    test: 'tests/reconcile-guards.test.ts',
    evidence:
      /\(fail\).*an exception during planning releases only a lease acquired by this run/,
  },
  {
    id: 'retire-replacement',
    file: dropSafety,
    find: '!ix.isUnique &&',
    replace: 'true &&',
    test: 'tests/reconcile-guards.test.ts',
    evidence:
      /\(fail\).*replacement indexes never inherit a retired index drop/,
  },
  {
    id: 'ignore-lease-takeover',
    file: reconcile,
    find: 'if (!(await args.lease.renew())) {',
    replace: 'if (false) {',
    test: 'tests/reconcile-guards.test.ts',
    evidence:
      /\(fail\).*a lease lost during the final catalog read prevents the drop/,
  },
  {
    id: 'stale-usage-write',
    file: dropSafety,
    find: 'if (!(await args.lease.canUpdateMeta())) return false;',
    replace: 'if (false) return false;',
    test: 'tests/reconcile-guards.test.ts',
    evidence:
      /\(fail\).*lease loss during a usage refresh prevents retirement metadata writes/,
  },
  {
    id: 'reuse-lost-lease',
    file: reconcile,
    find: 'if (!active) return false;',
    replace: 'if (false) return false;',
    test: 'tests/reconcile-guards.test.ts',
    evidence: /\(fail\).*a transient lease loss invalidates the plan/,
  },
  {
    id: 'erase-new-owner-meta',
    file: reconcile,
    find: "if (args.action.kind === 'drop' && (await args.lease.canUpdateMeta())) {",
    replace: "if (args.action.kind === 'drop') {",
    test: 'tests/reconcile-guards.test.ts',
    evidence:
      /\(fail\).*a reconciler that loses its lease mid-run stops before the next action/,
  },
  {
    id: 'deprecate-after-repair',
    file: plan,
    find: 'ix.isValid && isOwnedName(ix.name) && !args.desiredByName.has(ix.name)',
    replace: 'isOwnedName(ix.name) && !args.desiredByName.has(ix.name)',
    test: 'tests/clear-before-build.test.ts',
    evidence: /\(fail\).*obsolete invalid indexes are repaired/,
  },
  {
    id: 'create-without-repair',
    file: reconcile,
    find: 'if (repairIncomplete(args.state, action)) {',
    replace: 'if (false) {',
    test: 'tests/clear-before-build.test.ts',
    evidence: /\(fail\).*a failed or deferred repair never counts/,
  },
  {
    id: 'keep-primary-led-index',
    file: redundancy,
    find: 'if (servedByPrimaryKey(owned, indexes)) return true;',
    replace: 'if (false) return true;',
    test: 'tests/redundant-leftovers.test.ts',
    evidence: /\(fail\).*an index led by the primary key is dropped at once/,
  },
  {
    id: 'drop-both-twins',
    file: redundancy,
    find: '(!prefixCovers(owned, other) || other.name < owned.name)',
    replace: 'true',
    test: 'tests/redundant-leftovers.test.ts',
    evidence: /\(fail\).*of two equal leftovers exactly one is dropped/,
  },
  {
    id: 'forget-window-handover',
    file: plan,
    find: 'if (starting || inheriting.has(ix.name)) {',
    replace: 'if (starting) {',
    test: 'tests/redundant-leftovers.test.ts',
    evidence: /\(fail\).*a used narrow leftover hands its window/,
  },
  {
    id: 'scan-restarts-shadow',
    file: plan,
    find: '    shadowsKeptIndex(ix, indexes, desiredNames)\n      ? windowElapsed',
    replace: '    false\n      ? windowElapsed',
    test: 'tests/redundant-leftovers.test.ts',
    evidence: /\(fail\).*a scan never restarts the window/,
  },
  {
    id: 'trust-planned-handover',
    file: dropSafety,
    find: 'heirs.length === 0 ||',
    replace: 'true ||',
    test: 'tests/redundant-leftovers.test.ts',
    evidence: /\(fail\).*a use between planning and the drop/,
  },
];

export const campaign = {
  poolId: 'db-indexes-root-shared-ts',
  entry: import.meta,
  mutants,
} satisfies ScriptedCampaign;
runMutations(campaign);
