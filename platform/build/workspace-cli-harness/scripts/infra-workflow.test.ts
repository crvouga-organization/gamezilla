import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  isJsonRecord,
  optionalOf,
  requireRecord,
  requireStringArray,
} from './checked-json';
import { needsOf, stepsIn, type WorkflowStep } from './workflow-shape';

const WORKFLOWS = join(import.meta.dirname, '../../../../.github/workflows');

type Job = {
  readonly needs?: readonly string[] | undefined;
  readonly steps: readonly WorkflowStep[];
};
type Workflow = {
  readonly on: {
    readonly push?:
      | { readonly paths?: readonly string[] | undefined }
      | undefined;
    readonly workflow_dispatch?: unknown;
  };
  readonly jobs: Readonly<Record<string, Job>>;
};

function onOf(value: unknown): Workflow['on'] {
  if (!isJsonRecord(value)) return {};
  return {
    push: optionalOf(value['push'], (push) => ({
      paths: optionalOf(
        requireRecord(push, 'workflow push')['paths'],
        (paths) => requireStringArray(paths, 'workflow push paths')
      ),
    })),
    workflow_dispatch: value['workflow_dispatch'],
  };
}

function jobOf(value: unknown, name: string): Job {
  const job = requireRecord(value, `job ${name}`);
  return {
    needs: optionalOf(job['needs'], (needs) => needsOf(needs, `${name} needs`)),
    steps: job['uses'] ? [] : stepsIn(job, name),
  };
}

function workflowOf(source: string): Workflow {
  const root = requireRecord(Bun.YAML.parse(source), 'workflow');
  const jobs = requireRecord(root['jobs'], 'workflow jobs');
  return {
    on: onOf(root['on']),
    jobs: Object.fromEntries(
      Object.entries(jobs).map(([name, job]) => [name, jobOf(job, name)])
    ),
  };
}

function read(file: string): { source: string; workflow: Workflow } {
  const source = readFileSync(join(WORKFLOWS, file), 'utf8');
  return { source, workflow: workflowOf(source) };
}

const TOFU_TASK = /#(apply|plan|drift|unlock):|scripts\/tofu\.ts/;

test('OpenTofu applies when the stacks, the plan policy, the retired provider step or the product identity change, or on dispatch', () => {
  const { workflow } = read('deploy-infrastructure.yml');
  expect(workflow.on.push?.paths).toEqual([
    'product/infrastructure/infra-shared/tofu/**',
    'product/infrastructure/infra-shared/policy/**',
    'product/infrastructure/infra-shared/src/retired-provider-state.ts',
    'product/infrastructure/infra-server/scripts/retired-provider-state.ts',
    'product/infrastructure/infra-server/scripts/tofu.ts',
    'product/infrastructure/infra-server/scripts/github-security.ts',
    'product/infrastructure/infra-server/src/github-security.ts',
    'product/brand/product-identity-shared-neutral/product-identity.json',
    '.github/workflows/deploy-infrastructure.yml',
  ]);
  expect(workflow.on.workflow_dispatch).toBeDefined();
});

test('production applies its foundation, then its edge', () => {
  const { workflow } = read('deploy-infrastructure.yml');
  const production = workflow.jobs['infra-production'];
  expect(production?.needs).toEqual(['infra-fleet']);
  const order = (production?.steps ?? []).flatMap((step) => {
    const task = /#(apply:foundation|apply:edge)\b/.exec(step.run ?? '')?.[1];
    return task === undefined ? [] : [task];
  });
  expect(order).toEqual(['apply:foundation', 'apply:edge']);
});

test('only infrastructure workflows run OpenTofu', () => {
  for (const file of readdirSync(WORKFLOWS).filter((entry) =>
    /\.ya?ml$/.test(entry)
  )) {
    const { workflow } = read(file);
    const runsTofu = Object.values(workflow.jobs).some((job) =>
      job.steps.some((step) => TOFU_TASK.test(step.run ?? ''))
    );
    expect(runsTofu, file).toBe(
      [
        'deploy-infrastructure.yml',
        'verify-infrastructure-drift.yml',
        'verify-restore-drill.yml',
      ].includes(file)
    );
  }
});

// regression: pr-infra-plan-reads-fixture-state-bucket
test('every OpenTofu job runs with the configured product identity', () => {
  const { workflow } = read('deploy-infrastructure.yml');
  let checked = 0;
  for (const [name, job] of Object.entries(workflow.jobs)) {
    if (!job.steps.some((step) => TOFU_TASK.test(step.run ?? ''))) continue;
    checked += 1;
    const setup = job.steps.find(
      (step) => step.with?.['product-identity-mode']
    );
    expect(setup?.with?.['product-identity-mode'], name).toBe('configured');
  }
  expect(checked).toBeGreaterThan(0);
});
test('infrastructure and restore do not wait for the factory', () => {
  for (const file of [
    'deploy-infrastructure.yml',
    'verify-infrastructure-drift.yml',
    'verify-restore-drill.yml',
  ])
    expect(read(file).source).not.toMatch(
      /factory-paused|factory%2Fproduction/
    );
});
