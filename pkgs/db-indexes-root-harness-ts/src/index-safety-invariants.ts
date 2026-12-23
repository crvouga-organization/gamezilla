import { resolveConfig } from '@pkgs/db-indexes-root-shared-ts/config';
import { isOwnedName } from '@pkgs/db-indexes-root-shared-ts/naming';
import type { ReconcileReport } from '@pkgs/db-indexes-root-shared-ts/types';
import { BrokenContract } from '@pkgs/deterministic-scenario-shared-ts/broken-contract';
import type { SystemInvariant } from '@pkgs/deterministic-scenario-shared-ts/system-definition';
import type { IndexSafety } from './index-safety-system';
import { checkTuning } from './index-tuning';

export function reportFindings(
  { completed }: ReconcileReport,
  limit: number,
  isValid: (name: string) => boolean
) {
  const builds = completed.filter(
    ({ kind }) => kind === 'create' || kind === 'repair_invalid'
  ).length;
  const untrue = completed.find(({ kind, name }) =>
    kind === 'create' ? !isValid(name) : kind === 'drop' && isValid(name)
  );
  return {
    buildLimit:
      builds > limit
        ? `${String(builds)} builds in one run, the limit is ${String(limit)}`
        : null,
    falseCompletion:
      untrue === undefined
        ? null
        : `the run reported ${untrue.kind} ${untrue.name} as completed`,
  };
}

async function checkProtection(s: IndexSafety): Promise<void> {
  const indexes = await s.db.introspectIndexes();
  const protectedNames = new Set(s.fixture.protected.map((ix) => ix.name));
  for (const original of s.fixture.protected) {
    const matches = indexes.filter((ix) => ix.name === original.name);
    if (JSON.stringify(matches) !== JSON.stringify([original]))
      throw new BrokenContract('protected index changed', original.name);
  }
  const actions = s.plan?.actions ?? s.report?.plan.actions ?? [];
  for (const { name } of [
    ...actions,
    ...(s.report?.completed ?? []),
    ...s.writes,
  ])
    if (!isOwnedName(name) || protectedNames.has(name))
      throw new BrokenContract('operation outside ownership', name);
}

async function checkReport(s: IndexSafety): Promise<void> {
  if (s.report === null) return;
  const indexes = await s.db.introspectIndexes();
  const { buildLimit, falseCompletion } = reportFindings(
    s.report,
    resolveConfig(s.fixture.config).maxBuildsPerRun,
    (name) => indexes.some((ix) => ix.name === name && ix.isValid)
  );
  if (buildLimit !== null)
    throw new BrokenContract('build limit exceeded', buildLimit);
  if (falseCompletion !== null)
    throw new BrokenContract('incorrect completion', falseCompletion);
}

async function checkRecovery(s: IndexSafety): Promise<void> {
  const { report } = s;
  if (
    report === null ||
    report.leaseHeldElsewhere ||
    report.remaining.length + report.failed.length + report.deferred.length > 0
  )
    throw new BrokenContract(
      'unfinished recovery',
      s.error ?? JSON.stringify(report)
    );
  const indexes = await s.db.introspectIndexes();
  for (const want of report.plan.desired) {
    const found = indexes.filter((ix) => ix.name === want.name);
    if (found.length !== 1 || !found[0]?.isValid)
      throw new BrokenContract('missing or invalid desired index', want.name);
  }
}

const STEP = {
  domain: 'persistence',
  timing: 'step',
  guarantee: 'safety',
  severity: 'high',
  needs: ['virtualTime'],
  trust: 'proven',
} as const;

export const SAFETY_INVARIANTS: readonly SystemInvariant<IndexSafety>[] = [
  {
    ...STEP,
    id: 'index-safety.ownership',
    contract:
      'Only ordinary owned indexes can be targeted and every protected index stays unchanged.',
    scope: 'all plans, attempted writes and stored indexes',
    evidence: 'the protected index or out-of-scope action',
    severity: 'critical',
    basis: 'specs/db-indexes/ownership.feature',
    check: ({ surface }) => checkProtection(surface),
  },
  {
    ...STEP,
    id: 'index-safety.read-only-planning',
    contract:
      'Planning never attempts a write or changes the catalog, usage or retirement data.',
    scope: 'every planning request',
    evidence: 'the catalog or write attempts after planning',
    basis: 'specs/db-indexes/ownership.feature',
    check: ({ surface }) => {
      if (surface.planningChanged)
        throw new BrokenContract(
          'planning changed the database',
          JSON.stringify(surface.writes)
        );
    },
  },
  {
    ...STEP,
    id: 'index-safety.bounded-completions',
    contract:
      'Completed builds respect the configured limit and completed creates and drops agree with the catalog.',
    scope: 'every reported run',
    evidence: 'the build count or incorrectly reported action',
    basis: 'specs/db-indexes/budgets.feature',
    check: ({ surface }) => checkReport(surface),
  },
  {
    ...STEP,
    id: 'index-safety.tuning',
    contract:
      'The tuned indexes, usage and retirement windows follow declarations and use as the workload changes.',
    scope: 'changing workloads with a one-day retirement window',
    evidence:
      'an index, usage count or retirement time that differs from the model',
    basis: 'specs/db-indexes/retirement.feature',
    check: ({ surface }) => checkTuning(surface),
  },
  {
    ...STEP,
    id: 'index-safety.recovery',
    timing: 'settled',
    guarantee: 'recovery',
    contract:
      'A fresh reconciler with adequate budget finishes every desired build after faults cease.',
    scope: 'the catalog after fault-free recovery',
    evidence: 'unfinished work or a missing or invalid desired index',
    basis: 'specs/db-indexes/persisted-interruption.feature',
    check: ({ surface }) => checkRecovery(surface),
  },
];
