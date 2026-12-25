import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  optionalOf,
  requireRecord,
  requireString,
} from '@platform/workspace-cli-harness/checked-json';
import { needsOf } from '@platform/workspace-cli-harness/workflow-shape';
import fc from 'fast-check';

type HealthJob = {
  readonly if?: string | undefined;
  readonly needs?: readonly string[] | undefined;
};

function healthJobOf(value: unknown, name: string): HealthJob {
  const job = requireRecord(value, `health job ${name}`);
  return {
    if: optionalOf(job['if'], (condition) =>
      requireString(condition, `health job ${name} if`)
    ),
    needs: optionalOf(job['needs'], (needs) =>
      needsOf(needs, `health job ${name} needs`)
    ),
  };
}

const workflow = {
  jobs: Object.fromEntries(
    Object.entries(
      requireRecord(
        requireRecord(
          Bun.YAML.parse(
            readFileSync(
              join(
                import.meta.dirname,
                '../../../../.github/workflows/health.yml'
              ),
              'utf8'
            )
          ),
          'health workflow'
        )['jobs'],
        'health workflow jobs'
      )
    ).map(([name, job]) => [name, healthJobOf(job, name)])
  ),
};

function runsObjective(ref: string, cancelled = false) {
  const condition = present(
    present(
      workflow.jobs['health-objectives'],
      "workflow.jobs['health-objectives']"
    ).if,
    "workflow.jobs['health-objectives']!.if"
  );
  const predicates: Record<string, boolean> = {
    '!cancelled()': !cancelled,
    "github.ref == 'refs/heads/main'": ref === 'refs/heads/main',
  };
  const clauses = condition.replace(/^\$\{\{\s*|\s*\}\}$/g, '').split(' && ');
  for (const clause of clauses) {
    if (!Object.hasOwn(predicates, clause))
      throw new Error(`Unsupported Health condition: ${clause}`);
  }
  return clauses.every((clause) => predicates[clause]);
}

// regression: health-objectives-on-pull-request
test('historical availability does not mark the hosting fix PR as failed', () => {
  expect(runsObjective('refs/heads/fix/health-objectives-host-space')).toBe(
    false
  );
  expect(runsObjective('refs/pull/149/merge')).toBe(false);
});

test('only main measures historical availability', () => {
  assertProperty(
    'historical availability belongs to main',
    fc.property(
      fc.oneof(fc.constant('refs/heads/main'), fc.string()),
      fc.boolean(),
      (ref, cancelled) => {
        expect(runsObjective(ref, cancelled)).toBe(
          ref === 'refs/heads/main' && !cancelled
        );
      }
    )
  );
});

test('main still measures after live probes finish and branch probes remain enabled', () => {
  expect(
    present(
      workflow.jobs['health-objectives'],
      "workflow.jobs['health-objectives']"
    ).needs
  ).toEqual(['health-prd']);
  expect(
    present(workflow.jobs['health-prd'], "workflow.jobs['health-prd']").if
  ).toBe("needs.health-idle.outputs.idle == 'true'");
  expect(runsObjective('refs/heads/main')).toBe(true);
});

test('the production check is admitted by the Release-aware admission decision', () => {
  const health = readFileSync(
    join(import.meta.dirname, '../../../../.github/workflows/health.yml'),
    'utf8'
  );
  expect(health).toContain(
    'bun platform/build/workspace-cli-harness/scripts/health-admission.ts'
  );
  expect(health).toContain(
    'platform/build/workspace-cli-harness/scripts/checked-json.ts'
  );
  expect(health).toContain('GH_EVENT: ${{ github.event_name }}');
});

test.each([
  ['database hygiene', 'health-db-hygiene.ts'],
  ['measured infrastructure cost', 'cost-efficiency.ts'],
])(
  'health-objectives enforces production %s without continue-on-error',
  (_name, script) => {
    const health = readFileSync(
      join(import.meta.dirname, '../../../../.github/workflows/health.yml'),
      'utf8'
    );
    const parsed = requireRecord(Bun.YAML.parse(health), 'health workflow');
    const jobs = requireRecord(parsed['jobs'], 'health workflow jobs');
    const objectives = requireRecord(
      jobs['health-objectives'],
      'health-objectives'
    );
    const steps = objectives['steps'];
    expect(Array.isArray(steps)).toBe(true);
    if (!Array.isArray(steps)) return;
    const enforced = steps.find(
      (step) =>
        typeof step === 'object' &&
        step !== null &&
        'run' in step &&
        typeof step.run === 'string' &&
        step.run.includes(script)
    );
    expect(enforced).toBeDefined();
    expect(
      typeof enforced === 'object' &&
        enforced !== null &&
        'continue-on-error' in enforced
    ).toBe(false);
  }
);
