import { describe, expect, test } from 'bun:test';
import { evaluateObjective } from '../src/evaluate';
import type { Objective, Sli, Slo } from '../src/model';

const objective: Objective = {
  displayName: 'Every check passes',
  target: 1,
  op: null,
  value: null,
  timeSliceWindow: '1h',
  timeSliceTarget: 1,
};

const sli: Sli = {
  name: 'team-checks-passing',
  displayName: null,
  description: null,
  inline: false,
  metric: {
    kind: 'ratio',
    counter: false,
    good: null,
    bad: null,
    total: { type: 'product', spec: {} },
  },
};

const slo: Slo = {
  name: 'the-app-answers-people',
  displayName: 'The app answers people',
  description: null,
  service: 'app-shell',
  indicator: 'team-checks-passing',
  labels: { 'evidence-schedule': ['daily'] },
  timeWindow: {
    duration: '7d',
    isRolling: false,
    calendar: { startTime: '2025-01-06 00:00:00Z', timeZone: 'UTC' },
  },
  budgetingMethod: 'Timeslices',
  objectives: [objective],
  alertPolicies: [],
};

describe('calendar-window evidence schedule', () => {
  test('judges a mid-period calendar window against its full duration instead of throwing', () => {
    const nowMs = Date.UTC(2025, 0, 8, 12, 0, 0);
    const evaluation = evaluateObjective({
      slo,
      sli,
      objective,
      measurement: {
        kind: 'events',
        events: [
          { atMs: Date.UTC(2025, 0, 6, 9, 0, 0), good: true },
          { atMs: Date.UTC(2025, 0, 7, 9, 0, 0), good: true },
          { atMs: Date.UTC(2025, 0, 8, 9, 0, 0), good: true },
        ],
      },
      nowMs,
    });
    expect(evaluation.met).toBe(false);
    expect(evaluation.noEvidence).toBe(true);
    expect(evaluation.detail).toContain('incomplete evidence');
  });
});
