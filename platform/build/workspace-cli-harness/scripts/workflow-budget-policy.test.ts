import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type CiBudgets, parseCiBudgets } from './ci-budgets';
import {
  type WorkflowSources,
  workflowBudgetViolations,
} from './workflow-budget-policy';

const ROOT = join(import.meta.dirname, '../../../..');
const WORKFLOWS = join(ROOT, '.github/workflows');

function budgets(): CiBudgets {
  return parseCiBudgets(
    readFileSync(
      join(ROOT, 'platform/build/workspace-cli-harness/ci-budgets.json'),
      'utf8'
    )
  );
}

function repository(): WorkflowSources {
  return Object.fromEntries(
    readdirSync(WORKFLOWS)
      .filter((file) => file.endsWith('.yml'))
      .map((file) => [file, readFileSync(join(WORKFLOWS, file), 'utf8')])
  );
}

function withWorkflow(file: string, source: string): WorkflowSources {
  return { ...repository(), [file]: source };
}

function violations(sources: WorkflowSources): string {
  return workflowBudgetViolations(budgets(), sources).join('\n');
}

function boundWorkflowFiles(): string[] {
  return Object.values(budgets().stages).flatMap((stage) =>
    stage.workflows
      .filter((binding) => binding.platform !== true)
      .map((binding) => binding.file)
  );
}

describe('the repository workflows', () => {
  test('every workflow belongs to a stage and honors its budget', () => {
    expect(workflowBudgetViolations(budgets(), repository())).toEqual([]);
  });

  test('every workflow file is bound by exactly the stages that list it', () => {
    const bound = new Set(boundWorkflowFiles());
    expect([...bound].sort()).toEqual(Object.keys(repository()).sort());
  });
});

const release = repository()['deploy.yml'] ?? '';

describe('a workflow that tries to escape its budget', () => {
  test('a new workflow without a stage is refused', () => {
    expect(
      violations(
        withWorkflow(
          'extra.yml',
          'on: push\njobs:\n  a:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 1\n    steps: []\n'
        )
      )
    ).toContain('extra.yml: belongs to no CI stage');
  });

  test('a job without timeout-minutes is refused', () => {
    expect(
      violations(
        withWorkflow(
          'deploy.yml',
          release.replace('    timeout-minutes: 5\n', '')
        )
      )
    ).toContain('declare timeout-minutes');
  });

  test('a timeout above the stage ceiling is refused', () => {
    expect(
      violations(
        withWorkflow(
          'deploy.yml',
          release.replace('timeout-minutes: 5', 'timeout-minutes: 6')
        )
      )
    ).toContain('timeout-minutes 6 exceeds the 5 minute stage ceiling');
  });

  test('a stage stop that differs from the budget file is refused', () => {
    expect(
      violations(
        withWorkflow(
          'deploy.yml',
          release.replace("STAGE_SECONDS: '290'", "STAGE_SECONDS: '200'")
        )
      )
    ).toContain('STAGE_SECONDS 200 differs from the stage stop of 290s');
  });
});

describe('a workflow that tries to escape its budget', () => {
  test('removing the admission check is refused', () => {
    expect(
      violations(
        withWorkflow(
          'deploy.yml',
          release
            .replace('id: budget', 'id: other')
            .replace("STAGE_SECONDS: '290'", 'OTHER: x')
        )
      )
    ).toContain('check the remaining stage time');
  });

  test('continue-on-error on a verification step is refused', () => {
    expect(
      violations(
        withWorkflow(
          'deploy.yml',
          release.replace(
            '      - name: Check out the release tree\n',
            '      - name: Check out the release tree\n        continue-on-error: true\n'
          )
        )
      )
    ).toContain(
      'continue-on-error can turn a failed or timed out step into a pass'
    );
  });
});

describe('serialized deployment sections', () => {
  const deploy = release;

  test('a promotion that may be cancelled is refused', () => {
    const changed = deploy.replace(
      /(group: deploy-promote\n\s+)cancel-in-progress: false/,
      '$1cancel-in-progress: true'
    );
    expect(changed).not.toBe(deploy);
    expect(violations(withWorkflow('deploy.yml', changed))).toContain(
      'a promotion in flight must never be cancelled'
    );
  });

  test('a build that shares one group across commits is refused', () => {
    const changed = deploy.replace(
      /group: release-build-\$\{\{ github\.sha \}\}/,
      'group: release-build'
    );
    expect(changed).not.toBe(deploy);
    expect(violations(withWorkflow('deploy.yml', changed))).toContain(
      'must not share a concurrency group across commits'
    );
  });
});
