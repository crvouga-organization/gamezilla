import { expect, test } from 'bun:test';
import type { OpenSloDoc } from '@platform/openslo-shared/model';
import { alertRules } from '@product/infra-observability-server/alert-rules';
import {
  sloAlerts,
  tiersFor,
} from '@product/infra-observability-server/slo-alerts';
import { objectiveFiles } from './specs';

function integrityDocument(): OpenSloDoc {
  const file = objectiveFiles().find((file) =>
    file.path.endsWith('request-success.openslo.yaml')
  );
  const slo = file?.doc.slos[0];
  const objective = slo?.objectives[0];
  if (file === undefined || slo === undefined || objective === undefined)
    throw new Error('Missing fixture');
  return {
    ...file.doc,
    slos: [{ ...slo, objectives: [{ ...objective, target: 1 }] }],
  };
}

// regression: slo-zero-budget-divides-by-zero
test('zero-tolerance objectives page directly without an error budget or traffic floor', () => {
  const doc = integrityDocument();
  const slo = doc.slos[0];
  if (slo === undefined) throw new Error('Missing SLO');
  expect(tiersFor(slo)).toEqual([]);
  expect(sloAlerts(slo).policies).toEqual([]);
  const rules = alertRules([doc]);
  const rule = rules.find((rule) =>
    rule.name.endsWith(': integrity violation')
  );
  expect(rule?.severity).toBe('page');
  expect(rule?.window).toBe('5m');
  expect(rules.some((r) => r.name.includes('error budget spent'))).toBe(false);
});
