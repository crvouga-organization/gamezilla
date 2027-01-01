import { expect, test } from 'bun:test';
import { workflowJobs } from './workflow-jobs.ts';

test('production trace lookup keeps the injected archive credentials and reports query failures', () => {
  const step = workflowJobs('ops-diagnostics.yml')[
    'ops-diagnostics'
  ]?.steps.find((candidate) => candidate.run?.includes('obs.ts trace'));
  expect(step?.env?.['SECRETS_ENV']).toBe('prd');
  expect(step?.run).toContain('--source prod --env prd');
  expect(step?.run).not.toContain('|| true');
});
