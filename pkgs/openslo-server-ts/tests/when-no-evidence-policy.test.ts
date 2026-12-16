import { describe, expect, test } from 'bun:test';
import { noEvidencePolicy } from '@pkgs/openslo-server-ts/bun-test';
import type { Slo } from '@pkgs/openslo-shared-ts/model';
import type { ObjectivesBinding } from '@pkgs/openslo-shared-ts/registry';

function sampleSlo(name: string): Slo {
  return {
    name,
    displayName: name,
    description: '',
    service: 'runtime',
    indicator: `${name}-sli`,
    timeWindow: { duration: '7d', isRolling: true, calendar: null },
    budgetingMethod: 'Occurrences',
    objectives: [
      {
        displayName: 'all',
        target: 0.999,
        op: null,
        value: null,
        timeSliceTarget: null,
        timeSliceWindow: null,
      },
    ],
    labels: {},
    alertPolicies: [],
  };
}

function sampleBinding(
  whenNoEvidence: ObjectivesBinding['whenNoEvidence']
): ObjectivesBinding {
  return {
    spec: 'sample',
    measure: {},
    ...(whenNoEvidence === undefined ? {} : { whenNoEvidence }),
  };
}

describe('noEvidencePolicy', () => {
  test('supports static fail/quiet and dynamic per-SLO policy functions', () => {
    const first = sampleSlo('always-active');
    const second = sampleSlo('optional-route');
    expect(noEvidencePolicy(sampleBinding(undefined), first)).toBe('fail');
    expect(noEvidencePolicy(sampleBinding('quiet'), first)).toBe('quiet');
    const dynamic = sampleBinding((slo) =>
      slo.name === 'always-active' ? 'fail' : 'quiet'
    );
    expect(noEvidencePolicy(dynamic, first)).toBe('fail');
    expect(noEvidencePolicy(dynamic, second)).toBe('quiet');
  });
});
