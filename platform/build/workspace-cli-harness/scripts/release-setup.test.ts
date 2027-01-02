import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { requireArray, requireRecord } from './checked-json';
import { readTurboTasks } from './turbo-config';
import { stepsIn, type WorkflowStep } from './workflow-shape';

const ROOT = join(import.meta.dirname, '../../../..');
const MAIN_FETCH = 'actions/checkout@';

function yaml(path: string) {
  return requireRecord(
    Bun.YAML.parse(readFileSync(join(ROOT, path), 'utf8')),
    path
  );
}

const build = requireRecord(
  requireRecord(yaml('.github/workflows/deploy-web.yml')['jobs'], 'jobs')[
    'release-build'
  ],
  'release-build'
);
const buildSteps = stepsIn(build, 'release-build');
const setupSteps = stepsIn(
  yaml('.github/actions/release-setup/action.yml')['runs'],
  'release setup'
);

function indexOf(
  steps: readonly WorkflowStep[],
  match: (step: WorkflowStep) => boolean | undefined
): number {
  const index = steps.findIndex((step) => match(step) === true);
  expect(index).toBeGreaterThan(-1);
  return index;
}

const mobileSteps = stepsIn(
  requireRecord(
    requireRecord(
      yaml('.github/workflows/deploy-mobile-ota.yml')['jobs'],
      'mobile jobs'
    )['mobile-ota'],
    'mobile-ota'
  ),
  'mobile-ota'
);

const named = (name: string) => (step: WorkflowStep) => step.name === name;
const SOURCE = named('Restore the source already fetched today');
const HANDOFF = named('Hand the uploaded version to promotion');

test('the release build uses the Bun and Node that mise.toml pins', () => {
  const tools = requireRecord(
    requireRecord(
      Bun.TOML.parse(readFileSync(join(ROOT, 'mise.toml'), 'utf8')),
      'mise.toml'
    )['tools'],
    'tools'
  );
  const fetch = requireRecord(
    requireArray(build['steps'], 'steps')[0],
    'first step'
  );
  const env = requireRecord(fetch['env'], 'first step env');
  expect(env['BUN_VERSION']).toBe(tools['bun']);
  expect(env['NODE_VERSION']).toBe(tools['node']);
  for (const sum of ['BUN_SHA256', 'NODE_SHA256'])
    expect(env[sum]).toMatch(/^[0-9a-f]{64}$/);
  const run = present(buildSteps[0]?.run, 'first step run');
  expect(run).toContain('sha256sum --check --strict');
  expect(run.indexOf('fetch bun.zip')).toBeLessThan(run.indexOf('unzip'));
});

test('the code still comes from the official checkout, over the source of an earlier release', () => {
  const restore = indexOf(buildSteps, SOURCE);
  const checkout = indexOf(buildSteps, (step) =>
    step.uses?.startsWith(MAIN_FETCH)
  );
  expect(restore).toBeLessThan(checkout);
  expect(buildSteps[restore]?.with?.['restore-keys']).toBeUndefined();
  expect(buildSteps[checkout]?.with).toEqual({
    'persist-credentials': false,
    clean: false,
  });
});

test('mobile updates get their code and tools the same quick way', () => {
  const start = (steps: readonly WorkflowStep[]) =>
    steps.slice(
      0,
      1 +
        indexOf(
          steps,
          (step) => step.uses === './.github/actions/release-setup'
        )
    );
  expect(start(mobileSteps)).toEqual(start(buildSteps));
});

test('no step waits for work left running beside the build', () => {
  const generate = present(setupSteps.at(-1)?.run, 'generation');
  expect(generate).toContain('} > /dev/null 2>&1 &');
  const install = present(setupSteps[0]?.run, 'install');
  expect(install).toContain('> "$RUNNER_TEMP/install.log" 2>&1 &');
});

test('saving caches never holds a release back', () => {
  const handoff = indexOf(buildSteps, HANDOFF);
  const saves = buildSteps.flatMap((step, index) =>
    step.uses?.startsWith('actions/cache/save@') ? [index] : []
  );
  expect(saves).toHaveLength(2);
  for (const save of saves) expect(save).toBeGreaterThan(handoff);
  expect(
    [...buildSteps, ...setupSteps].filter((step) =>
      step.uses?.startsWith('actions/cache@')
    )
  ).toEqual([]);
});

test('messages and artwork are generated from the configured identity, without a shared cache token', () => {
  const generate = present(
    setupSteps.at(-1)?.run,
    'generation runs last in the release setup'
  );
  const identity = generate.indexOf('configure:identity');
  expect(identity).toBeGreaterThan(-1);
  for (const later of [
    'task:i18n:compile',
    '//#task:tokens:generate',
    '#generate:browser',
    '#generate:brand-artifacts',
  ])
    expect(generate.indexOf(later), later).toBeGreaterThan(identity);
  expect(generate).toContain('echo "MESSAGES_OUTCOME=$outcome"');
  for (const app of ['stack', 'client'])
    expect(
      readFileSync(join(ROOT, `apps/${app}/vite.config.mts`), 'utf8')
    ).toContain("process.env['MESSAGES_OUTCOME']");
  const source = readFileSync(
    join(ROOT, '.github/actions/release-setup/action.yml'),
    'utf8'
  );
  expect(source).toContain("TURBO_TOKEN: ''");
  expect(
    readTurboTasks(ROOT)[
      '@product/release-gate-harness#generate:brand-artifacts'
    ]?.inputs
  ).toContain(
    '$TURBO_ROOT$/product/brand/product-identity-shared-neutral/product-identity.json'
  );
});
