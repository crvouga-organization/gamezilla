import { expect, test } from 'bun:test';
import { staticMetricSource } from '@platform/observability-archive-shared/metric-archive';
import { syncPhaseReport } from '@product/infra-observability-server/sync-phase-report';
import { counter, HOUR, MINUTE } from './metric-fixtures';

const NOW = Date.UTC(2027, 0, 1, 12);

function answers(cohort: string, outcome: string, perSecond: number) {
  return counter({
    name: 'sync.work.phase',
    environment: 'prd',
    attributes: {
      'app.sync.target': 'read-answer-tail',
      'app.sync.cohort': cohort,
      'app.outcome': outcome,
    },
    perSecond,
    range: { fromMs: NOW - 2 * HOUR, toMs: NOW, stepMs: MINUTE },
  });
}

test('the phase report counts people only and says when nothing was measured', async () => {
  const report = await syncPhaseReport({
    source: staticMetricSource([
      ...answers('foreground', 'good', 0.5),
      ...answers('foreground', 'bad', 0.25),
      ...answers('synthetic', 'bad', 9),
    ]),
    environment: 'prd',
    nowMs: NOW,
  });
  expect(report).toMatch(/within 400 ms of sending: (\d+) of \d+/);
  const [, good, total] = /sending: (\d+) of (\d+)/.exec(report) ?? [];
  expect(Number(good) / Number(total)).toBeCloseTo(2 / 3, 2);
  expect(report).toContain('within 50 ms of the answer: no events');
});
