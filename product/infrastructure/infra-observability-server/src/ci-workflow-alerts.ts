import { lastOf } from '@platform/observability-archive-shared/metric-query';
import type { AlertRule } from './alert-rule';
import {
  CI_WORKFLOW_DIMENSION,
  CI_WORKFLOW_METRIC,
} from './ci-workflow-results';
import { gaugeSeriesOver } from './rule-questions';
import { REPOSITORY_URL } from './slo-alerts';

const CI_RESULT_LOOKBACK = '26h';

export function ciWorkflowAlerts(): readonly AlertRule[] {
  return [
    {
      key: 'ci-workflow-failing',
      name: 'An important CI workflow is failing on main',
      window: CI_RESULT_LOOKBACK,
      severity: 'page',
      owner: 'platform',
      covers: [],
      summary:
        'The latest Health or Verify Nightly run on main failed (the firing label names the workflow). Its GitHub issue "<Workflow> is failing on main" links the run; fix the root cause on one pull request and confirm the next run on main is green.',
      runbook: `${REPOSITORY_URL}/product/infrastructure/infra-observability-server/src/ci-workflow-alerts.ts`,
      investigate: 'bun obs errors --since 26h --source prod',
      productionOnly: false,
      metrics: [CI_WORKFLOW_METRIC.name],
      firing: async (question) =>
        (
          await gaugeSeriesOver(question, {
            metric: CI_WORKFLOW_METRIC.name,
            window: CI_RESULT_LOOKBACK,
            by: [CI_WORKFLOW_DIMENSION],
          })
        ).flatMap((series) => {
          const last = lastOf(series);
          return last !== null && last < 1
            ? [{ labels: series.labels, value: last }]
            : [];
        }),
    },
  ];
}
