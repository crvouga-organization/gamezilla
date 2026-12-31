import type { Run } from './workflow-evidence';

type Issue = { body: string | null; state?: string };
const timestamp = (body: string | null, field: string) =>
  Date.parse(
    body?.match(new RegExp('^' + field + ' ([0-9TZ:.+-]+)', 'm'))?.[1] ?? ''
  );

function seconds(before: number, after: number) {
  return Math.max(0, Math.round((after - before) / 1000));
}

export function impact(run: Run) {
  if (
    run.event === 'missing-observer' ||
    run.event === 'schedule-watch' ||
    run.event.startsWith('completion-')
  )
    return 'Missing evidence';
  if (
    /\/(?:deploy-|repair-|verify-(?:availability|production-smoke|recovery|live-journeys|service-objectives))/.test(
      run.path
    )
  )
    return 'Production investigation';
  return 'Verification or operations';
}

function longest(values: number[]) {
  const measured = values.filter(Number.isFinite);
  return measured.length ? Math.max(...measured) : null;
}

export function failureMetrics(
  issues: Iterable<Issue>,
  updates: Issue[],
  now: number
) {
  const open = [...issues].filter((issue) => issue.state === 'open');
  const resolved = updates.filter((issue) => issue.state === 'closed');
  const failed = updates.filter((issue) => issue.state === 'open');
  return {
    open: open.length,
    oldestOpenSeconds: longest(
      open.map(({ body }) => seconds(timestamp(body, 'First observed'), now))
    ),
    missingChecks: open.filter(
      ({ body }) =>
        body?.includes('Impact: Missing evidence') ||
        /event `(?:schedule-watch|missing-observer|completion-)/.test(
          body ?? ''
        )
    ).length,
    productionInvestigations: open.filter(({ body }) =>
      body?.includes('Impact: Production investigation')
    ).length,
    observedFailures: failed.length,
    longestDetectionSeconds: longest(
      failed.map(({ body }) =>
        seconds(
          timestamp(body, 'Run started'),
          timestamp(body, 'Latest failure')
        )
      )
    ),
    longestReportingDelaySeconds: longest(
      failed.map(({ body }) => seconds(timestamp(body, 'Latest failure'), now))
    ),
    verifiedRecoveries: resolved.length,
    longestRecoverySeconds: longest(
      resolved.map(({ body }) =>
        seconds(
          timestamp(body, 'First observed'),
          timestamp(body, 'Verified recovery')
        )
      )
    ),
  };
}

export function metricsSummary(metrics: ReturnType<typeof failureMetrics>) {
  return [
    '## Verification health',
    'Open issue counts are current. Timing shows the longest observed interval in seconds. Detection starts at run creation. Production investigations indicate possible exposure. Player impact is measured separately.',
    '',
    '| Metric | Value |',
    '| --- | ---: |',
    ...Object.entries(metrics).map(
      ([field, value]) => '| ' + field + ' | ' + (value ?? '—') + ' |'
    ),
    '',
  ].join('\n');
}
