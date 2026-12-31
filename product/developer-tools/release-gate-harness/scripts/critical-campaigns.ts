// @io-wall-ok filesystem process
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { slashPath } from '@platform/os-shared/slash-path';
import { parseJunit } from '@platform/test-runtime-shared/junit-cases';
import {
  type criticalInputs,
  type criticalSession,
  measures,
  scheduleCoverage,
} from '@product/test-world-harness/critical-measures';
import { caseOutcomes } from '@product/test-world-harness/critical-test-history';
import { campaignWorkers } from '@product/test-world-harness/critical-workers';
import { executionFailures, mandatoryCases } from './coverage-thresholds';
import { listSourceFiles, type PackagePlan } from './packages';

export type Campaign = 'plain' | 'instrumented';
type Snapshot = ReturnType<typeof criticalInputs>;

export function selectedCampaign(
  value: string | undefined
): Campaign | undefined {
  if (!value) return undefined;
  if (value === 'plain' || value === 'instrumented') return value;
  throw new Error('Unknown critical campaign ' + value);
}

export function mutationEvidenceFailures(reports: readonly string[]): string[] {
  const cases = reports.flatMap(parseJunit);
  const errors: string[] = [];
  for (const [path, name] of mandatoryCases) {
    const rows = cases.filter(
      (row) =>
        slashPath(row.file).replace(/^\.\//, '') === path && row.name === name
    );
    if (rows.length !== 1 || rows[0]?.status !== 'passed')
      errors.push(
        'Expected one successful mutation test in ' + path + ': ' + name
      );
  }
  return errors;
}

export function campaignFingerprint(
  { head, range, digest }: Snapshot,
  reports: readonly string[]
): string {
  return createHash('sha256')
    .update(JSON.stringify([head, range, digest, caseOutcomes(reports)]))
    .digest('hex');
}

export function saveFingerprint(
  artifacts: string,
  snapshot: Snapshot,
  reports: readonly string[]
): void {
  writeFileSync(
    join(artifacts, 'cases.sha256'),
    campaignFingerprint(snapshot, reports)
  );
}

export function instrument(
  root: string,
  plans: readonly PackagePlan[],
  snapshot: Snapshot,
  jobs: number
) {
  const sources = new Map(
    plans.map(({ dir }) => [
      slashPath(relative(root, dir)),
      listSourceFiles(dir),
    ])
  );
  return measures(sources, snapshot, jobs);
}

export async function instrumentedCampaign(
  { root, artifacts }: { readonly root: string; readonly artifacts: string },
  plans: readonly PackagePlan[],
  { snapshot, requireSameInputs }: ReturnType<typeof criticalSession>
): Promise<void> {
  const width = campaignWorkers();
  const { execution, reports } = await instrument(root, plans, snapshot, width);
  requireSameInputs();
  const violations = executionFailures(execution);
  writeFileSync(
    join(artifacts, 'execution.json'),
    `${JSON.stringify({ snapshot, execution, violations }, null, 2)}\n`
  );
  saveFingerprint(artifacts, snapshot, reports);
  process.stdout.write(
    `[coverage] instrumented ${String(plans.length)} packages (jobs=${String(width)})\n`
  );
  for (const failure of violations) process.stderr.write(`${failure}\n`);
  process.exit(violations.length > 0 ? 1 : 0);
}

export function scheduleCampaign<T, U>(
  { campaign, jobs }: { campaign: Campaign | undefined; jobs: number },
  baseline: (width: number) => Promise<T>,
  instrumented: ((width: number) => Promise<U>) | undefined
) {
  if (campaign !== 'plain')
    return scheduleCoverage(jobs, baseline, instrumented);
  const width = campaignWorkers();
  return scheduleCoverage<T, U>(width, baseline, undefined, width);
}
