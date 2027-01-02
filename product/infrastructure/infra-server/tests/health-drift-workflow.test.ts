import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import { CREDENTIAL_ENV } from '@product/infra-shared/tofu-command';
import { workflowJobs } from './workflow-jobs';

test('Health and Infra supply the same GitHub credentials for production foundation', () => {
  const health = present(
    workflowJobs('verify-live-journeys.yml')['health-prd'],
    'Health job'
  );
  const diagnostic = present(
    workflowJobs('verify-live-journey-diagnostics.yml')[
      'health-prd-diagnostic'
    ],
    'Diagnostic job'
  );
  const infra = present(
    workflowJobs('deploy-infrastructure.yml')['infra-production'],
    'Infra job'
  );
  for (const job of [health, diagnostic]) {
    expect(job.env?.['SECRETS_ENV']).toBe('prd');
    for (const key of Object.values(CREDENTIAL_ENV.foundation)) {
      const value = job.env?.[key];
      expect(value).toBe(infra.env?.[key]);
      expect(value).toMatch(/^\$\{\{ (?:secrets|vars)\.[A-Z_]+ \}\}$/);
    }
    expect(job.steps.some((step) => step.run === 'bun run health:local')).toBe(
      true
    );
    expect(
      job.steps.some(
        (step) => step.uses === './.github/actions/visual-renderer'
      )
    ).toBe(true);
  }
});

test('Verify Live Journeys runs continuously with plain dispatch and single-run concurrency', () => {
  const parsed: unknown = Bun.YAML.parse(
    readFileSync(
      join(
        findWorkspaceRoot(import.meta.dir),
        '.github/workflows/verify-live-journeys.yml'
      ),
      'utf8'
    )
  );
  expect(parsed).toMatchObject({
    on: {
      schedule: [{ cron: '3,33 * * * *' }],
      workflow_dispatch: null,
    },
    concurrency: {
      group: '${{ github.workflow }}',
      'cancel-in-progress': false,
    },
  });
});
