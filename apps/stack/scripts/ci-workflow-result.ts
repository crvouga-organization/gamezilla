#!/usr/bin/env bun

// @io-wall-ok process

import { wallClock } from '@platform/clock-shared/wall';
import {
  ciWorkflowResultRequest,
  isCiWorkflow,
} from '@product/infra-observability-server/ci-workflow-results';
import { recordMetrics } from './telemetry-archive-record';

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
  let status = 0;
  for (const environment of parseEnvs(option(argv, 'envs'))) {
    const outcome = await recordMetrics({
      environment,
      body: JSON.stringify(
        ciWorkflowResultRequest({
          workflow,
          passed,
          environment,
          atMs: wallClock.now(),
        })
      ),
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
