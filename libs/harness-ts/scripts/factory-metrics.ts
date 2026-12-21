// @io-wall-ok filesystem process environment
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { criticalTestMetrics } from './critical-test-history';
import { feedbackMetrics } from './factory-feedback';
import {
  agentMetrics,
  ciHistoryMetrics,
  coverageMetrics,
  deploymentMetrics,
  mergeMetrics,
  qualityMetrics,
  verificationMetrics,
} from './factory-outcomes';
import { shardMetrics, turboMetrics } from './factory-samples';

const MAX_FILE_BYTES = 128 * 1024 * 1024;
const MAX_SOURCE_BYTES = 512 * 1024 * 1024;

function readJson(path: string): unknown {
  if (statSync(path).size > MAX_FILE_BYTES)
    throw new Error('Factory evidence file exceeds the size budget');
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new Error('Unreadable factory evidence JSON');
  }
}

function* evidence(
  dir: string,
  pattern: RegExp,
  limit = Number.MAX_SAFE_INTEGER
): Generator<unknown> {
  if (!existsSync(dir)) return;
  let bytes = 0;
  for (const name of readdirSync(dir)
    .filter((name) => pattern.test(name))
    .sort()
    .slice(-limit)) {
    const path = join(dir, name);
    bytes += statSync(path).size;
    if (bytes > MAX_SOURCE_BYTES)
      throw new Error('Factory evidence exceeds the size budget');
    yield readJson(path);
  }
}

function optional<T>(path: string, measure: (value: unknown) => T): T | null {
  return existsSync(path) ? measure(readJson(path)) : null;
}

export function collectFactoryMetrics(root: string) {
  const cache = join(root, '.cache');
  const verify = join(cache, 'verify-ci');
  const observations = join(cache, 'factory-metrics');
  return {
    schemaVersion: 1,
    criticalTests: criticalTestMetrics(
      evidence(
        join(observations, 'critical-tests'),
        /^\d+-[a-f0-9]{64}\.json$/,
        32
      )
    ),
    turbo: turboMetrics(
      evidence(join(root, '.turbo/runs'), /^[a-zA-Z0-9_-]+\.json$/)
    ),
    verification: optional(join(verify, 'verdict.json'), verificationMetrics),
    shardResults: shardMetrics(
      evidence(join(verify, 'results'), /^shard-\d+\.json$/)
    ),
    coverage: optional(join(cache, 'coverage/summary.json'), coverageMetrics),
    ciHistory: optional(
      join(cache, 'ci-stats/ci-history.json'),
      ciHistoryMetrics
    ),
    deployments: optional(
      join(observations, 'deployments.json'),
      deploymentMetrics
    ),
    feedback: optional(join(observations, 'feedback.json'), feedbackMetrics),
    merges: optional(join(observations, 'merges.json'), mergeMetrics),
    quality: optional(join(observations, 'quality.json'), qualityMetrics),
    agentTasks: optional(join(observations, 'agent-tasks.json'), agentMetrics),
  };
}

function observed(
  value: { readonly matched: number; readonly total: number } | undefined | null
) {
  return value?.total
    ? String(value.matched) + ' / ' + String(value.total)
    : 'Unavailable';
}

function coverageRows(
  coverage: ReturnType<typeof collectFactoryMetrics>['coverage']
) {
  return [
    `| Scripted mutants detected | ${observed(coverage?.mutants)} |`,
    `| Required mutation tests passed | ${observed(coverage?.requiredMutationTests)} |`,
    `| Failed coverage runs | ${coverage?.failedRuns ?? 'Unavailable'} |`,
    `| Coverage and mutation gate violations | ${coverage?.failedRequirements ?? 'Unavailable'} |`,
    `| Coverage duration (ms) | ${coverage?.durationMs ?? 'Unavailable'} |`,
    `| Coverage packages | ${coverage?.packages ?? 'Unavailable'} |`,
    `| Statements covered | ${observed(coverage?.execution?.statements)} |`,
    `| Changed statements covered | ${observed(coverage?.execution?.changedStatements)} |`,
    `| Branches covered | ${observed(coverage?.execution?.branches ?? coverage?.branches)} |`,
  ];
}

function latencyRows(
  label: string,
  times: { p50: number | null; p95: number | null } | undefined
) {
  return [
    `| ${label} p50 (ms) | ${times?.p50 ?? 'Unavailable'} |`,
    `| ${label} p95 (ms) | ${times?.p95 ?? 'Unavailable'} |`,
  ];
}

function feedbackRows(
  feedback: ReturnType<typeof collectFactoryMetrics>['feedback']
) {
  return [
    `| Merged reports without production evidence | ${feedback?.mergedWithoutProductionEvidence ?? 'Unavailable'} |`,
    ...latencyRows(
      'Client-reported submission to issue',
      feedback?.reportToIssueMs
    ),
    ...latencyRows(
      'In-app feedback merge to production',
      feedback?.mergeToProductionMs
    ),
    `| Client-reported submission to production samples | ${feedback?.reportToProductionMs.samples ?? 'Unavailable'} |`,
    ...latencyRows(
      'Client-reported submission to production',
      feedback?.reportToProductionMs
    ),
    ...latencyRows('In-app feedback issue to merge', feedback?.issueToMergeMs),
    ...latencyRows(
      'In-app feedback issue to production',
      feedback?.issueToProductionMs
    ),
  ];
}

function historyRows(result: ReturnType<typeof collectFactoryMetrics>) {
  return [
    `| Verified agent tasks | ${observed(result.agentTasks?.verified)} |`,
    `| Metered tokens per verified task, including failed attempts | ${result.agentTasks?.tokensPerVerifiedTask ?? 'Unavailable'} |`,
    ...feedbackRows(result.feedback),
    `| Integration eligibility p95 (ms) | ${result.merges?.timeToEligibilityMs.p95 ?? 'Unavailable'} |`,
    `| Successful automated merges among resolved attempts | ${observed(result.merges?.automatedMergeSuccess)} |`,
    `| Pending automated merges | ${result.merges?.pending ?? 'Unavailable'} |`,
    `| Cancelled automated merges | ${result.merges?.cancelled ?? 'Unavailable'} |`,
    `| Successful automated deployments | ${observed(result.deployments?.automatedDeploymentSuccess)} |`,
    `| Successful rollback attempts | ${observed(result.deployments?.rollbackSuccess)} |`,
    `| Production probes collected | ${observed(result.quality?.sampleCompleteness)} |`,
    `| Healthy production probes among observations | ${observed(result.quality?.observedAvailability)} |`,
    `| Escaped defects | ${result.quality?.escapedDefects ?? 'Unavailable'} |`,
    `| Regressions among escaped defects | ${observed(result.quality?.regressionsAmongEscapes)} |`,
    `| Escaped performance regressions | ${result.quality?.performanceRegressions ?? 'Unavailable'} |`,
    `| Security findings | ${result.quality?.securityFindings.total ?? 'Unavailable'} |`,
    `| Dependency findings | ${result.quality?.dependencyFindings.total ?? 'Unavailable'} |`,
    `| Architecture violations | ${result.quality?.architectureViolations ?? 'Unavailable'} |`,
  ];
}
export function metricsMarkdown(
  result: ReturnType<typeof collectFactoryMetrics>
) {
  const { verification, shardResults, turbo, coverage, criticalTests } = result;
  const counts = (...values: number[]) =>
    criticalTests.runs ? values.join(' / ') : 'Unavailable';
  return [
    '### Factory measurements',
    '',
    '| Measurement | Observed |',
    '| --- | ---: |',
    `| Verification task failures | ${verification?.failed ?? 'Unavailable'} |`,
    `| Missing or interrupted tasks | ${verification ? verification.missing + verification.interrupted : 'Unavailable'} |`,
    `| Uncached shard tasks passed | ${observed(shardResults.uncachedTaskSuccess)} |`,
    `| Shard task p95 (ms) | ${shardResults.uncachedTaskMs.p95 ?? 'Unavailable'} |`,
    `| Completed Turbo runs passing | ${observed(turbo.completedRuns)} |`,
    `| Turbo wall time p95 (ms) | ${turbo.wallMs.p95 ?? 'Unavailable'} |`,
    `| Repeated test hashes with mixed outcomes | ${observed(turbo.sameHashTestsWithMixedOutcomes)} |`,
    `| Median time from failed to passing task (ms) | ${turbo.taskRecovery.untilNextPassingRunMs.p50 ?? 'Unavailable'} |`,
    `| Turbo first failure p50 (ms) | ${turbo.firstFailedTaskMs.p50 ?? 'Unavailable'} |`,
    `| Repeated critical cases with mixed outcomes | ${observed(result.criticalTests.mixedOutcomes)} |`,
    `| Critical test runs with failed or incomplete execution | ${counts(criticalTests.incomplete, criticalTests.runs)} |`,
    `| Skipped, ambiguous or absent critical cases | ${counts(criticalTests.skipped, criticalTests.ambiguous, criticalTests.missing)} |`,
    ...coverageRows(coverage),
    ...historyRows(result),
    '',
    'Critical test comparisons cover the latest 32 available baseline runs and group by measured inputs, platform, runtime and property settings. Mixed outcomes require investigation. A later pass cannot clear a failed gate.',
    '',
    'Only evidence present on this runner is included. Cached tasks are excluded from task timing and repeatability measurements.',
    '',
  ].join('\n');
}

if (import.meta.main) {
  const root = join(import.meta.dirname, '../../..');
  const report = collectFactoryMetrics(root);
  const out = join(root, '.cache/factory-metrics');
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, 'summary.json'),
    JSON.stringify(report, null, 2) + '\n'
  );
  const summary = process.env['GITHUB_STEP_SUMMARY'];
  if (summary) appendFileSync(summary, metricsMarkdown(report));
  process.stdout.write(metricsMarkdown(report));
}
