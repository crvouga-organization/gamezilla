#!/usr/bin/env bun
// @io-wall-ok process clock

import { execFileSync } from 'node:child_process';
import {
  arrayOf,
  integerBetween,
  isString,
  literal,
  objectOf,
  parseChecked,
} from '@platform/workspace-cli-harness/checked-shape';

export type CommitRecord = {
  readonly sha: string;
  readonly subject: string;
};

export type DeployRunRecord = {
  readonly kind: 'release' | 'rollback';
  readonly conclusion: 'success' | 'failure' | 'cancelled';
  readonly canaryFailed?: boolean;
  readonly attempt?: number;
};

export type ReleaseTelemetryThresholds = {
  readonly maxRevertRate: number;
  readonly maxRollbackRate: number;
  readonly minSampleSize: number;
};

export type CommitHistorySummary = {
  readonly totalCommits: number;
  readonly revertCount: number;
  readonly revertRate: number;
  readonly revertShas: readonly string[];
};

export type DeployRunsSummary = {
  readonly releaseCount: number;
  readonly releaseFailures: number;
  readonly rollbackCount: number;
  readonly canaryFailures: number | null;
  readonly retriedReleases: number;
  readonly releaseCancelled: number;
  readonly rollbackCancelled: number;
  readonly rollbackFailures: number;
  readonly canaryUnknown: number;
  readonly rollbackRate: number;
};

export type ReleaseTelemetryEvaluation = {
  readonly ok: boolean;
  readonly breaches: readonly string[];
  readonly warnings: readonly string[];
};

export const DEFAULT_RELEASE_THRESHOLDS: ReleaseTelemetryThresholds = {
  maxRevertRate: 0.1,
  maxRollbackRate: 0.15,
  minSampleSize: 5,
};

const REVERT_SUBJECT_PATTERN = /^revert(?:\s+["'(]|\s*:|\s+)/i;

export function isRevertCommitSubject(subject: string): boolean {
  return REVERT_SUBJECT_PATTERN.test(subject.trim());
}

export function summarizeCommitHistory(
  commits: readonly CommitRecord[]
): CommitHistorySummary {
  const revertShas = commits
    .filter((commit) => isRevertCommitSubject(commit.subject))
    .map((commit) => commit.sha);
  const totalCommits = commits.length;
  const revertCount = revertShas.length;
  return {
    totalCommits,
    revertCount,
    revertRate: totalCommits === 0 ? 0 : revertCount / totalCommits,
    revertShas,
  };
}

export function summarizeDeployRuns(
  runs: readonly DeployRunRecord[]
): DeployRunsSummary {
  const releases = runs.filter((run) => run.kind === 'release');
  const releaseRuns = releases.filter((run) => run.conclusion !== 'cancelled');
  const rollbackRuns = runs.filter((run) => run.kind === 'rollback');
  const releaseCount = releaseRuns.length;
  const releaseFailures = releaseRuns.filter(
    (run) => run.conclusion === 'failure'
  ).length;
  const rollbackCount = rollbackRuns.filter(
    (run) => run.conclusion === 'success'
  ).length;
  const canaryUnknown = releaseRuns.filter(
    (run) => run.canaryFailed === undefined
  ).length;
  const canaryFailures =
    canaryUnknown === releaseCount
      ? null
      : releaseRuns.filter((run) => run.canaryFailed === true).length;
  const retriedReleases = releaseRuns.filter(
    (run) => (run.attempt ?? 1) > 1
  ).length;
  return {
    releaseCount,
    releaseFailures,
    rollbackCount,
    canaryFailures,
    retriedReleases,
    canaryUnknown,
    releaseCancelled: releases.length - releaseCount,
    rollbackCancelled: rollbackRuns.filter(
      (run) => run.conclusion === 'cancelled'
    ).length,
    rollbackFailures: rollbackRuns.filter((run) => run.conclusion === 'failure')
      .length,
    rollbackRate: releaseCount === 0 ? 0 : rollbackCount / releaseCount,
  };
}

export function evaluateReleaseTelemetry(
  history: CommitHistorySummary,
  deploys: DeployRunsSummary,
  thresholds: ReleaseTelemetryThresholds = DEFAULT_RELEASE_THRESHOLDS
): ReleaseTelemetryEvaluation {
  const breaches: string[] = [];
  const warnings: string[] = [];
  if (
    history.totalCommits >= thresholds.minSampleSize &&
    history.revertRate > thresholds.maxRevertRate
  ) {
    breaches.push(
      `Revert rate ${(history.revertRate * 100).toFixed(1)}% (${String(history.revertCount)}/${String(history.totalCommits)}) exceeds ${(thresholds.maxRevertRate * 100).toFixed(1)}%.`
    );
  }
  if (
    deploys.releaseCount >= thresholds.minSampleSize &&
    deploys.rollbackRate > thresholds.maxRollbackRate
  ) {
    breaches.push(
      `Rollback rate ${(deploys.rollbackRate * 100).toFixed(1)}% (${String(deploys.rollbackCount)}/${String(deploys.releaseCount)}) exceeds ${(thresholds.maxRollbackRate * 100).toFixed(1)}%.`
    );
  }
  if (deploys.canaryFailures !== null && deploys.canaryFailures > 0) {
    warnings.push(
      `Observed ${String(deploys.canaryFailures)} failed canary release(s).`
    );
  }
  if (deploys.rollbackFailures > 0)
    warnings.push(
      `Observed ${String(deploys.rollbackFailures)} failed rollback run(s).`
    );
  if (deploys.releaseFailures > 0) {
    warnings.push(
      `Observed ${String(deploys.releaseFailures)} failed release run(s).`
    );
  }
  return { ok: breaches.length === 0, breaches, warnings };
}

export function formatReleaseTelemetryReport(
  history: CommitHistorySummary,
  deploys: DeployRunsSummary,
  evaluation: ReleaseTelemetryEvaluation
): string {
  const canaries =
    deploys.canaryFailures === null
      ? 'canary failures unavailable'
      : `${String(deploys.canaryFailures)} canary failed`;
  const lines = [
    `Commits: ${String(history.totalCommits)} total, ${String(history.revertCount)} reverts (${(history.revertRate * 100).toFixed(1)}%)`,
    `Completed workflows: ${String(deploys.releaseCount)} releases (${String(deploys.releaseFailures)} failed, ${String(deploys.retriedReleases)} retried, ${canaries}), ${String(deploys.rollbackCount)} successful rollback runs (${(deploys.rollbackRate * 100).toFixed(1)}%)`,
    `Cancelled workflows: ${String(deploys.releaseCancelled)} releases, ${String(deploys.rollbackCancelled)} rollbacks. Missing canary evidence: ${String(deploys.canaryUnknown)}.`,
    `Revert and rollback thresholds: ${evaluation.ok ? 'OK' : 'BREACH'}`,
    ...evaluation.breaches.map((breach) => `BREACH: ${breach}`),
    ...evaluation.warnings.map((warning) => `WARNING: ${warning}`),
  ];
  return lines.join('\n');
}

function readWindowDays(argv: readonly string[]): number {
  const raw = argv
    .find((arg) => arg.startsWith('--window-days='))
    ?.slice('--window-days='.length);
  if (raw === undefined) return 14;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid --window-days value: "${raw}"`);
  }
  return parsed;
}

function readFirstParentCommits(windowDays: number): readonly CommitRecord[] {
  const raw = execFileSync(
    'git',
    [
      'log',
      '--first-parent',
      `--since=${String(windowDays)} days ago`,
      '--pretty=format:%H\t%s',
    ],
    { encoding: 'utf8' }
  );
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const tab = line.indexOf('\t');
      return tab === -1
        ? { sha: line, subject: '' }
        : { sha: line.slice(0, tab), subject: line.slice(tab + 1) };
    });
}

const releasePage = objectOf({
  total_count: integerBetween(0, 1000),
  workflow_runs: arrayOf(
    objectOf({
      id: integerBetween(1, Number.MAX_SAFE_INTEGER),
      head_branch: literal('main'),
      path: isString,
      status: literal('completed'),
      event: isString,
      display_title: isString,
      run_attempt: integerBetween(1, Number.MAX_SAFE_INTEGER),
      conclusion: isString,
    })
  ),
});

function releaseKind(
  path: string,
  event: string,
  title: string
): DeployRunRecord['kind'] {
  if (path === '.github/workflows/deploy-web.yml') {
    if (event === 'push' && title === 'Deploy Web · push') return 'release';
    if (event === 'workflow_dispatch' && title === 'Deploy Web · manual')
      return 'release';
  }
  if (
    path === '.github/workflows/repair-rollback.yml' &&
    event === 'workflow_dispatch' &&
    title === 'Repair Rollback'
  )
    return 'rollback';
  throw new Error('Unknown Release trigger');
}

export function parseReleasePages(raw: string): DeployRunRecord[] {
  const runs = new Map<number, DeployRunRecord>();
  let total: number | undefined;
  for (const line of raw.trim().split('\n')) {
    const page = parseChecked(releasePage, line, 'Release history');
    total ??= page.total_count;
    if (total !== page.total_count)
      throw new Error('Release history changed during collection');
    for (const run of page.workflow_runs) {
      const kind = releaseKind(run.path, run.event, run.display_title);
      if (runs.has(run.id)) throw new Error('Duplicate Release run');
      const conclusion = run.conclusion;
      if (
        conclusion !== 'success' &&
        conclusion !== 'failure' &&
        conclusion !== 'cancelled'
      )
        throw new Error('Unsupported Release conclusion');
      runs.set(run.id, {
        kind,
        conclusion,
        attempt: run.run_attempt,
      });
    }
  }
  if (total !== runs.size) throw new Error('Incomplete Release history');
  return [...runs.values()];
}

function readReleaseRuns(days: number) {
  const now = Date.now();
  const from = new Date(now - days * 86_400_000).toISOString();
  const range = encodeURIComponent(from + '..' + new Date(now).toISOString());
  return ['deploy-web.yml', 'repair-rollback.yml'].flatMap((workflow) => {
    const path = `repos/{owner}/{repo}/actions/workflows/${workflow}/runs?branch=main&status=completed&per_page=100&created=${range}`;
    return parseReleasePages(
      execFileSync(
        'gh',
        [
          'api',
          path,
          '--paginate',
          '--jq',
          '{total_count, workflow_runs: [.workflow_runs[] | {id, head_branch, path, status, event, display_title, run_attempt, conclusion}]}',
        ],
        { encoding: 'utf8', timeout: 45000, maxBuffer: 1024 * 1024 }
      )
    );
  });
}

function runCli(argv: readonly string[]): void {
  const windowDays = readWindowDays(argv);
  const history = summarizeCommitHistory(readFirstParentCommits(windowDays));
  const deploys = summarizeDeployRuns(readReleaseRuns(windowDays));
  const evaluation = evaluateReleaseTelemetry(history, deploys);
  if (argv.includes('--json')) {
    process.stdout.write(
      `${JSON.stringify({ windowDays, history, deploys, evaluation }, null, 2)}\n`
    );
    return;
  }
  process.stdout.write(
    `${formatReleaseTelemetryReport(history, deploys, evaluation)}\n`
  );
}

if (import.meta.main) {
  runCli(process.argv.slice(2));
}
