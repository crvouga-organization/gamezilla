#!/usr/bin/env bun
// @io-wall-ok process

import {
  ciWorkflowResultRequest,
  isCiWorkflow,
} from '@product/observability-server/ci-workflow-results';
import { exportSecretsMapLive } from '@product/secrets-server/secrets-io';
import { wallClock, wallTimers } from '@platform/clock-shared/wall';
import { createDeadlineFetch } from '@platform/http-client-shared/deadline-fetch';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import { sendMetrics } from './health-check-results';

function option(argv: readonly string[], name: string): string {
  const at = argv.indexOf(`--${name}`);
  const value = at === -1 ? undefined : argv[at + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new Error(`ci-workflow-result: --${name} is required`);
  }
  return value;
}

export function parseEnvs(text: string): readonly string[] {
  const value: unknown = JSON.parse(text);
  if (
    !Array.isArray(value) ||
    !value.every((env): env is string => typeof env === 'string')
  ) {
    throw new Error(
      `ci-workflow-result: --envs must be a JSON list, got ${text}`
    );
  }
  return value;
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const workflow = option(argv, 'workflow');
  if (!isCiWorkflow(workflow)) {
    console.error(`ci-workflow-result: unknown workflow ${workflow}`);
    process.exit(2);
  }
  const passed = option(argv, 'passed') === 'true';
  const fetch = createDeadlineFetch({
    fetch: createGlobalHttpClient().fetch,
    timers: wallTimers,
    timeoutMs: 15_000,
  });
  let status = 0;
  for (const environment of parseEnvs(option(argv, 'envs'))) {
    const outcome = await sendMetrics({
      body: JSON.stringify(
        ciWorkflowResultRequest({
          workflow,
          passed,
          environment,
          atMs: wallClock.now(),
        })
      ),
      secrets: await exportSecretsMapLive(environment),
      fetch,
    });
    if (outcome.recorded) {
      process.stdout.write(
        `ci-workflow-result: ${workflow} ${passed ? 'passed' : 'failed'} recorded in ${environment}\n`
      );
    } else {
      console.error(
        `ci-workflow-result: ${workflow} not recorded in ${environment}: ${outcome.reason}`
      );
      status = 1;
    }
  }
  process.exit(status);
}
