import type { GitHubAccess } from '@libs/exploratory-findings-server-ts/gh-command';
import { readGitHub } from '@libs/exploratory-findings-server-ts/gh-command';
import * as z from 'zod';

const RUN = z.object({
  id: z.int(),
  path: z.string(),
  event: z.string(),
  status: z.string().nullable(),
  conclusion: z.string().nullable(),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
});
const PAGE = z.object({ workflow_runs: z.array(RUN) });
const WORKFLOW = z.object({ state: z.string() });

export type WorkflowRun = z.infer<typeof RUN>;

export const EXPLORATORY_WORKFLOW = 'exploratory-testing.yml';
export const REGRESSION_WORKFLOW = 'regression-testing.yml';
export const CONTRACTS_WORKFLOW = 'browser-contracts.yml';
export const HEALTH_WORKFLOW = 'exploratory-testing-health.yml';

export function isRunOf({ path }: WorkflowRun, workflow: string): boolean {
  return path.split('@')[0]?.endsWith(`/${workflow}`) === true;
}

export function isActive({ status }: WorkflowRun): boolean {
  return status !== 'completed';
}

async function runs(
  access: GitHubAccess,
  query: string
): Promise<readonly WorkflowRun[]> {
  return PAGE.parse(
    await readGitHub(access, [`repos/${access.repository}/actions/${query}`])
  ).workflow_runs;
}

export async function runsWithStatus(
  access: GitHubAccess,
  status: 'queued' | 'in_progress'
): Promise<readonly WorkflowRun[]> {
  return runs(access, `runs?status=${status}&per_page=100`);
}

export async function runsOnMain(
  access: GitHubAccess,
  workflow: string
): Promise<readonly WorkflowRun[]> {
  return runs(access, `workflows/${workflow}/runs?branch=main&per_page=20`);
}

export async function workflowState(
  access: GitHubAccess,
  workflow: string
): Promise<string> {
  return WORKFLOW.parse(
    await readGitHub(access, [
      `repos/${access.repository}/actions/workflows/${workflow}`,
    ])
  ).state;
}
