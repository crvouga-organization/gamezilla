import {
  arrayOf,
  checked,
  type GuardedType,
  isAny,
  isSafeInteger,
  isString,
  jsonField,
  objectOf,
  optional,
} from '@platform/factory-shared/checked-shape';
import type { Pipelines } from '@platform/factory-shared/operations-ports';
import type { PipelineRun, Trigger } from '@platform/factory-shared/schedule';
import type { GitHubApi } from './api';
import type { GitHubConfig } from './github-config';

const TRIGGERS: Readonly<Record<string, Trigger>> = {
  schedule: 'schedule',
  workflow_dispatch: 'manual',
  push: 'push',
  issues: 'item',
};
const OUTCOMES: Readonly<Record<string, PipelineRun['outcome']>> = {
  success: 'success',
  failure: 'failure',
  cancelled: 'cancelled',
  skipped: 'skipped',
};

const isRun = objectOf({
  id: isSafeInteger,
  run_attempt: isSafeInteger,
  event: isString,
  display_title: isString,
  status: isString,
  conclusion: optional(isAny),
  created_at: isString,
  updated_at: isString,
  html_url: optional(isString),
});
const isRuns = arrayOf(isRun);

function phase(status: string): PipelineRun['phase'] {
  if (status === 'completed') return 'done';
  return status === 'in_progress' ? 'running' : 'waiting';
}
function outcome(conclusion: unknown): PipelineRun['outcome'] {
  if (typeof conclusion !== 'string' || !conclusion) return 'none';
  return OUTCOMES[conclusion] ?? 'other';
}
function readRun(
  run: GuardedType<typeof isRun>,
  recoveryTitle: string | undefined
): PipelineRun {
  return {
    id: run.id,
    attempt: run.run_attempt,
    trigger: TRIGGERS[run.event] ?? 'other',
    title: run.display_title,
    recovery:
      recoveryTitle !== undefined && run.display_title === recoveryTitle,
    phase: phase(run.status),
    outcome: outcome(run.conclusion),
    createdAt: run.created_at,
    updatedAt: run.updated_at,
    url: run.html_url ?? '',
  };
}

export function pipelines(
  api: GitHubApi,
  repository: string,
  config: GitHubConfig,
  runId: string | undefined
): Pipelines {
  const at = (path: string) => `repos/${repository}/actions/${path}`;
  const toRun = (run: GuardedType<typeof isRun>) =>
    readRun(run, config.recoveryTitle);
  const workflow = (pipeline: string): string => {
    const file = config.workflows[pipeline];
    if (file === undefined)
      throw new Error(`No workflow is configured for ${pipeline}`);
    return file;
  };
  const listed = async (path: string, what: string) =>
    checked(
      isRuns,
      jsonField(await api.rest('GET', at(path)), 'workflow_runs'),
      what
    ).map(toRun);
  return {
    async current() {
      if (runId === undefined || !/^\d+$/.test(runId))
        throw new Error('The clock needs the id of its own run');
      return toRun(
        checked(isRun, await api.rest('GET', at(`runs/${runId}`)), 'this run')
      );
    },
    runs: (pipeline) =>
      listed(
        `workflows/${workflow(pipeline)}/runs?branch=${config.trunk}&per_page=30`,
        `the ${pipeline} runs`
      ),
    recent: (limit) => listed(`runs?per_page=${limit}`, 'the recent runs'),
    async start(pipeline, inputs = {}) {
      await api.rest('POST', at(`workflows/${workflow(pipeline)}/dispatches`), {
        ref: config.trunk,
        inputs,
      });
    },
  };
}
