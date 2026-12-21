import {
  count,
  distribution,
  flag,
  fraction,
  list,
  record,
  text,
} from './factory-samples';

function executionMetrics(value: unknown) {
  if (value === undefined) return null;
  const packages = Object.values(record(value)).map(record);
  function aggregate(key: 'statements' | 'branches' | 'changed') {
    let hit = 0;
    let total = 0;
    for (const pkg of packages) {
      const pair = list(pkg[key]);
      if (pair.length !== 2) throw new Error('Invalid execution evidence');
      const item = fraction(count(pair[0]), count(pair[1]));
      hit += item.matched;
      total += item.total;
    }
    return fraction(hit, total);
  }
  return {
    packages: packages.length,
    statements: aggregate('statements'),
    changedStatements: aggregate('changed'),
    branches: aggregate('branches'),
  };
}

function mutantMetrics(value: unknown) {
  if (value === undefined) return null;
  const mutants = record(value);
  const detected = fraction(count(mutants['killed']), count(mutants['total']));
  const evidence = Object.values(record(mutants['campaigns'])).map(count);
  if (
    !evidence.length ||
    !detected.total ||
    evidence.reduce((sum, n) => sum + n, 0) !== detected.matched
  )
    throw new Error('Inconsistent mutation counts');
  return detected;
}

function mutationTests(value: unknown) {
  if (value === undefined) return null;
  const tests = record(value);
  return fraction(count(tests['passed']), count(tests['total']));
}

export function coverageMetrics(value: unknown) {
  const input = record(value);
  const totals = record(input['totals']);
  const meta = record(input['meta']);
  const packages = count(meta['ranPackages']);
  const execution = executionMetrics(input['execution']);
  if (execution && (execution.packages !== packages || !packages))
    throw new Error('Incomplete package observations');
  return {
    packages,
    failedRuns: list(meta['failed']).length,
    failedRequirements:
      input['violations'] === undefined
        ? null
        : list(input['violations']).map(text).length,
    durationMs:
      meta['durationMs'] === undefined ? null : count(meta['durationMs']),
    requiredMutationTests: mutationTests(input['mutationTests']),
    mutants: mutantMetrics(input['mutants']),
    lines: fraction(count(totals['linesHit']), count(totals['linesFound'])),
    functions: fraction(
      count(totals['functionsHit']),
      count(totals['functionsFound'])
    ),
    execution,
    branches: fraction(
      count(totals['branchesHit']),
      count(totals['branchesFound'])
    ),
    files: fraction(count(totals['filesReached']), count(totals['filesTotal'])),
  };
}

export function verificationMetrics(value: unknown) {
  const input = record(value);
  const suites = list(input['suites']).map(record);
  const tasks = suites.reduce((n, suite) => n + count(suite['tasks']), 0);
  const failed = suites.flatMap((suite) => list(suite['failed']).map(record));
  if (count(input['failures']) !== failed.length || failed.length > tasks)
    throw new Error('Inconsistent verification verdict');
  const passed = flag(input['passed']);
  if (passed && (failed.length > 0 || tasks === 0))
    throw new Error('Invalid passing verdict');
  const reasons = failed.map((row) => text(row['reason']));
  if (
    reasons.some(
      (reason) => !['failed', 'missing', 'interrupted'].includes(reason)
    )
  )
    throw new Error('Unknown failure reason');
  const security = suites.find((suite) => suite['name'] === 'Security');
  return {
    passed,
    tasks,
    failed: reasons.filter((reason) => reason === 'failed').length,
    interrupted: reasons.filter((reason) => reason === 'interrupted').length,
    missing: reasons.filter((reason) => reason === 'missing').length,
    securityGateFailures: security
      ? list(security['failed'])
          .map(record)
          .filter((failure) => failure['reason'] === 'failed').length
      : null,
  };
}

const WORKFLOWS = [
  'Verify PR',
  'Verify Merge Queue',
  'Verify Nightly',
  'Release',
];

function seconds(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
    throw new Error('Invalid workflow duration');
  return value;
}

function historicalDuration(value: unknown) {
  if (value === undefined) return null;
  const duration = record(value);
  const samples = count(duration['count']);
  return {
    samples,
    p50: samples ? seconds(duration['p50']) : null,
    p95: samples ? seconds(duration['p95']) : null,
  };
}

function workflowMetrics(workflow: string, row: ReturnType<typeof record>) {
  const conclusions = record(row['conclusions']);
  const passed = count(conclusions['success'] ?? 0);
  const failed =
    count(conclusions['failure'] ?? 0) + count(conclusions['timed_out'] ?? 0);
  const runs = count(row['runs']);
  return {
    workflow,
    completedSuccess: fraction(passed, passed + failed),
    excluded: count(runs - passed - failed),
    wallSeconds: historicalDuration(row['wallClock']),
    passingWallSeconds: historicalDuration(row['passingWallClock']),
  };
}

export function ciHistoryMetrics(value: unknown) {
  const input = record(value);
  const history = record(input['history']);
  const rows = list(history['workflows']).map(record);
  const fromMs = count(Date.parse(text(history['from'])));
  const toMs = count(Date.parse(text(history['to'])));
  if (toMs <= fromMs) throw new Error('Invalid CI history window');
  return {
    fromMs,
    toMs,
    skippedRuns: count(input['skippedRuns']),
    pullRequestVerdictSeconds: historicalDuration(
      history['prValidationSeconds']
    ),
    workflows: WORKFLOWS.flatMap((name) => {
      const row = rows.find((entry) => entry['workflow'] === name);
      return row ? [workflowMetrics(name, row)] : [];
    }),
  };
}

export function uniqueRecords(value: unknown) {
  const rows = list(value).map(record);
  if (new Set(rows.map((row) => text(row['id']))).size !== rows.length)
    throw new Error('Duplicate observation');
  return rows;
}

function recovery(
  row: ReturnType<typeof record>,
  failed: boolean,
  promoted: number
) {
  const rollback = row['rollbackSucceeded'];
  const recovered = row['recoveredAtMs'];
  if (
    !failed &&
    (rollback !== undefined ||
      recovered !== undefined ||
      row['failedAtMs'] !== undefined)
  )
    throw new Error('Recovery without a failed deployment');
  const recoveryMs =
    recovered === undefined
      ? null
      : count(count(recovered) - count(row['failedAtMs']));
  if (failed && count(row['failedAtMs']) < promoted)
    throw new Error('Failure precedes deployment');
  return {
    recoveryMs,
    rollback: rollback === undefined ? null : flag(rollback),
  };
}

function deployment(
  row: ReturnType<typeof record>,
  fromMs: number,
  toMs: number
) {
  const promoted = count(row['promotedAtMs']);
  if (promoted < fromMs || promoted >= toMs)
    throw new Error('Deployment outside observation window');
  const leadMs = count(promoted - count(row['committedAtMs']));
  const failed = flag(row['failed']);
  const automated = flag(row['automated']);
  const rework = flag(row['rework']);
  return {
    leadMs,
    failed,
    automated,
    rework,
    ...recovery(row, failed, promoted),
  };
}

export function deploymentMetrics(value: unknown) {
  const source = record(value);
  const fromMs = count(source['fromMs']);
  const toMs = count(source['toMs']);
  if (toMs <= fromMs) throw new Error('Invalid observation window');
  const rows = uniqueRecords(source['deployments']).map((row) =>
    deployment(row, fromMs, toMs)
  );
  const failed = rows.filter((row) => row.failed);
  const automated = rows.filter((row) => row.automated);
  const rollbacks = failed.filter((row) => row.rollback !== null);
  return {
    fromMs,
    toMs,
    promotionsPerDay: (rows.length * 86_400_000) / (toMs - fromMs),
    changeLeadMs: distribution(rows.map((row) => row.leadMs)),
    changeFailure: fraction(failed.length, rows.length),
    rework: fraction(rows.filter((row) => row.rework).length, rows.length),
    recoveryMs: distribution(
      failed.flatMap((row) => (row.recoveryMs === null ? [] : [row.recoveryMs]))
    ),
    unrecovered: failed.filter((row) => row.recoveryMs === null).length,
    rollbackSuccess: fraction(
      rollbacks.filter((row) => row.rollback).length,
      rollbacks.length
    ),
    automatedDeploymentSuccess: fraction(
      automated.filter((row) => !row.failed).length,
      automated.length
    ),
  };
}

function taskRates(tasks: readonly Observation[]) {
  const verified = tasks.filter((task) => flag(task['verified']));
  const completed = tasks.filter((task) => flag(task['completed']));
  if (verified.some((task) => !task['completed']))
    throw new Error('Verification without task completion');
  const metered = tasks.filter(
    (task) =>
      task['inputTokens'] !== undefined && task['outputTokens'] !== undefined
  );
  const inputs = count(
    metered.reduce((n, task) => n + count(task['inputTokens']), 0)
  );
  const outputs = count(
    metered.reduce((n, task) => n + count(task['outputTokens']), 0)
  );
  const tokens = count(inputs + outputs);
  const verifiedMetered = metered.filter((task) => task['verified']).length;
  return {
    tokensPerVerifiedTask:
      verifiedMetered && tokens ? tokens / verifiedMetered : null,
    completion: fraction(completed.length, tasks.length),
    verified: fraction(verified.length, tasks.length),
    meteredTasks: metered.length,
    inputTokens: metered.length ? inputs : null,
    outputTokens: metered.length ? outputs : null,
    verifiedTasksPerToken: tokens ? verifiedMetered / tokens : null,
  };
}

type Observation = ReturnType<typeof record>;

export function agentMetrics(value: unknown) {
  const tasks = uniqueRecords(value);
  const groups = new Map<string, Observation[]>();
  for (const task of tasks) {
    if (task['model'] === undefined && task['stage'] === undefined) continue;
    const model = text(task['model']);
    const stage = text(task['stage']);
    if (
      !/^[a-zA-Z0-9._-]{1,100}$/.test(model) ||
      !['implementation', 'review', 'diagnosis'].includes(stage)
    )
      throw new Error('Invalid model or execution stage');
    const key = stage + '/' + model;
    const group = groups.get(key) ?? [];
    group.push(task);
    groups.set(key, group);
  }
  const byStageAndModel = Object.fromEntries(
    Array.from(groups, ([key, group]) => [key, taskRates(group)])
  );
  return { ...taskRates(tasks), byStageAndModel };
}

export function observationWindow(source: Observation) {
  const from = count(source['fromMs']);
  const to = count(source['toMs']);
  if (from >= to) throw new Error('Empty observation window');
  return { from, to };
}

export function inWindow(
  value: unknown,
  window: ReturnType<typeof observationWindow>
) {
  const at = count(value);
  if (at < window.from || at >= window.to)
    throw new Error('Observation outside window');
  return at;
}

function mergeTimeline(
  row: Observation,
  window: ReturnType<typeof observationWindow>,
  outcome: string,
  started: number
) {
  const eligible =
    row['eligibleAtMs'] === undefined
      ? null
      : inWindow(row['eligibleAtMs'], window);
  const ended =
    row['endedAtMs'] === undefined ? null : inWindow(row['endedAtMs'], window);
  if (
    (outcome === 'pending') !== (ended === null) ||
    (ended ?? window.to) < (eligible ?? started)
  )
    throw new Error('Inconsistent merge timeline');
  return eligible;
}

function mergeAttempt(
  row: Observation,
  window: ReturnType<typeof observationWindow>
) {
  const revision = text(row['revision']);
  if (!/^[a-f0-9]{40}$/.test(revision))
    throw new Error('Invalid integration revision');
  const started = inWindow(row['startedAtMs'], window);
  const automated = flag(row['automated']);
  const outcome = text(row['outcome']);
  if (
    !['merged', 'rejected', 'failed', 'pending', 'cancelled'].includes(outcome)
  )
    throw new Error('Unknown integration outcome');
  const eligible = mergeTimeline(row, window, outcome, started);
  if (eligible !== null && row['verifiedRevision'] !== revision)
    throw new Error('Stale merge evidence');
  if (
    outcome === 'merged' &&
    (eligible === null || row['mergedRevision'] !== revision)
  )
    throw new Error('Unverified merge result');
  return {
    revision,
    automated,
    outcome,
    eligibilityMs: eligible === null ? null : count(eligible - started),
  };
}

export function mergeMetrics(value: unknown) {
  const source = record(value);
  const window = observationWindow(source);
  const attempts = uniqueRecords(source['attempts']).map((row) =>
    mergeAttempt(row, window)
  );
  const merged = attempts.filter((row) => row.outcome === 'merged');
  if (new Set(merged.map((row) => row.revision)).size !== merged.length)
    throw new Error('Duplicate merge result');
  const automated = attempts.filter((row) => row.automated);
  const resolved = automated.filter(
    (row) => row.outcome !== 'pending' && row.outcome !== 'cancelled'
  );
  return {
    fromMs: window.from,
    toMs: window.to,
    attempts: attempts.length,
    timeToEligibilityMs: distribution(
      attempts.flatMap((row) =>
        row.eligibilityMs === null ? [] : [row.eligibilityMs]
      )
    ),
    automatedMergeSuccess: fraction(
      resolved.filter((row) => row.outcome === 'merged').length,
      resolved.length
    ),
    pending: automated.filter((row) => row.outcome === 'pending').length,
    cancelled: automated.filter((row) => row.outcome === 'cancelled').length,
    rejected: automated.filter((row) => row.outcome === 'rejected').length,
    failed: automated.filter((row) => row.outcome === 'failed').length,
  };
}

function monitoring(value: unknown) {
  const report = record(value);
  const expected = count(report['expected']);
  const measured = count(report['measured']);
  const healthy = count(report['healthy']);
  return {
    sampleCompleteness: fraction(measured, expected),
    observedAvailability: fraction(healthy, measured),
  };
}

function severityCounts(value: unknown) {
  const row = record(value);
  const critical = count(row['critical']);
  const high = count(row['high']);
  const medium = count(row['medium']);
  const low = count(row['low']);
  return {
    critical,
    high,
    medium,
    low,
    total: count(critical + high + medium + low),
  };
}

export function qualityMetrics(value: unknown) {
  const source = record(value);
  const window = observationWindow(source);
  const defects = uniqueRecords(source['escapedDefects']);
  for (const row of defects) inWindow(row['detectedAtMs'], window);
  const regressions = defects.filter((row) => flag(row['regression']));
  const performance = defects.filter((row) => flag(row['performance']));
  return {
    fromMs: window.from,
    toMs: window.to,
    escapedDefects: defects.length,
    regressionsAmongEscapes: fraction(regressions.length, defects.length),
    performanceRegressions: performance.filter((row) => row['regression'])
      .length,
    ...monitoring(source['probes']),
    securityFindings: severityCounts(source['securityFindings']),
    dependencyFindings: severityCounts(source['dependencyFindings']),
    architectureViolations: count(source['architectureViolations']),
  };
}
