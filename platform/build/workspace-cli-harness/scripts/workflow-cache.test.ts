import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import {
  type JsonRecord,
  jsonField,
  jsonRecordField,
  jsonString,
} from './json-fields';
import { readRootTurbo, readTurboTasks } from './turbo-config';
import { workspaceDirectories } from './workspace-globs';

const root = join(import.meta.dirname, '../../../..');
const SETUP_ACTION = '.github/actions/setup/action.yml';

function text(value: unknown, key: string): string {
  return jsonString(jsonField(value, key)) ?? '';
}

function withOf(step: unknown): JsonRecord | undefined {
  return jsonRecordField(step, 'with');
}

function listField(value: unknown, key: string): readonly unknown[] {
  const list = jsonField(value, key);
  if (!Array.isArray(list)) throw new TypeError(`expected a list at ${key}`);
  return list;
}

function setupSteps(source: string): readonly unknown[] {
  return listField(jsonField(Bun.YAML.parse(source), 'runs'), 'steps');
}

function jobSteps(workflow: unknown, job: string): readonly unknown[] {
  return listField(jsonField(jsonField(workflow, 'jobs'), job), 'steps');
}

function suiteWorkflow(file = 'verify-randomized-tests'): unknown {
  return Bun.YAML.parse(
    readFileSync(join(root, `.github/workflows/${file}.yml`), 'utf8')
  );
}

function stringsOf(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

// regression: nightly-random-missing-conftest
// regression: nightly-random-missing-opentofu
test.each(['conftest', 'opentofu'])(
  'the random suite installs %s for policy properties',
  (tool) => {
    const workflow = suiteWorkflow();
    expect(workflow).toMatchObject({
      jobs: {
        'verify-nightly-random': {
          steps: expect.arrayContaining([
            expect.objectContaining({
              uses: './.github/actions/setup',
              with: expect.objectContaining({
                tools: expect.stringMatching(
                  new RegExp('(?:^|\\s)' + tool + '(?:\\s|$)')
                ),
              }),
            }),
          ]),
        },
      },
    });
  }
);

// regression: nightly-random-nested-worker-contention
test('randomized suites own the runner one worker pool at a time', () => {
  const random = jobSteps(suiteWorkflow(), 'verify-nightly-random').find(
    (step) => text(step, 'name') === 'verify-nightly:random'
  );
  const env = jsonRecordField(random, 'env');
  expect(jsonField(env, 'TURBO_CONCURRENCY')).toBe('1');
  expect(jsonField(env, 'PBT_CONCURRENCY')).toBe('1');
});

// regression: ci-provider-api-dependency-cache-ref
// regression: windows-dependency-tree-cache-eperm
// regression: mise-action-upgrade-stale-version-contract
test('workspace jobs install frozen dependencies and never archives the linked trees', () => {
  const source = readFileSync(join(root, SETUP_ACTION), 'utf8');
  const steps = setupSteps(source);
  const install = steps.findIndex(
    (step) =>
      jsonField(step, 'run') ===
      'bun install --frozen-lockfile --ignore-scripts'
  );
  expect(install).toBeGreaterThan(-1);
  expect(jsonField(steps[install], 'if')).toBe("inputs.workspace == 'true'");
  expect(source).toMatch(/uses: jdx\/mise-action@[0-9a-f]{40} # v5\./);
  for (const step of steps)
    expect(text(withOf(step), 'key')).not.toMatch(
      /github\.(ref|head_ref|base_ref)|GITHUB_REF/
    );
  expect(
    steps.filter(
      (step) =>
        text(step, 'uses').startsWith('actions/cache') &&
        text(withOf(step), 'path').includes('node_modules')
    )
  ).toEqual([]);
});

// regression: windows-ci-installs-agent-tools
test('setup never installs the laptop-only coding-agent tools or Swift', () => {
  const source = readFileSync(join(root, SETUP_ACTION), 'utf8');
  const mise = readFileSync(join(root, 'mise.toml'), 'utf8');
  const disabled = /MISE_DISABLE_TOOLS=([^"\s]+)/.exec(source)?.[1];
  expect(disabled?.split(',')).toEqual([
    'pipx:graphifyy',
    'pipx:serena-agent',
    'swift',
  ]);
  for (const tool of present(disabled, 'disabled').split(','))
    expect(
      mise.includes(`"${tool}"`) || new RegExp(`^${tool} = `, 'm').test(mise)
    ).toBe(true);
});

function isCacheStep(step: unknown, action: string): boolean {
  return (
    text(step, 'uses').startsWith(action) &&
    text(withOf(step), 'path') === '.cache/setup-generation'
  );
}

test('setup installs with no secret in the environment, restoring generation from a GitHub cache', () => {
  const steps = setupSteps(readFileSync(join(root, SETUP_ACTION), 'utf8'));
  const restore = steps.findIndex((step) =>
    isCacheStep(step, 'actions/cache/restore')
  );
  const install = steps.findIndex(
    (step) =>
      jsonField(step, 'run') ===
      'bun install --frozen-lockfile --ignore-scripts'
  );
  const generate = steps.findIndex(
    (step) => jsonField(step, 'name') === 'Restore generated workspace outputs'
  );
  const save = steps.findIndex((step) =>
    isCacheStep(step, 'actions/cache/save')
  );
  const pinTurbo = steps.findIndex(
    (step) => jsonField(step, 'name') === 'Pin the Turbo Remote Cache team'
  );
  expect(pinTurbo).toBeGreaterThan(-1);
  expect(pinTurbo).toBeGreaterThan(save);
  expect(jsonField(steps[pinTurbo], 'if')).toBe("inputs.workspace == 'true'");
  expect(restore).toBeGreaterThan(-1);
  expect(install).toBeGreaterThan(restore);
  expect(generate).toBeGreaterThan(install);
  expect(save).toBeGreaterThan(generate);
  expect(jsonField(steps[restore], 'if')).toBe("inputs.workspace == 'true'");
  expect(
    jsonField(jsonRecordField(steps[generate], 'env'), 'TURBO_CACHE_DIR')
  ).toBe('.cache/setup-generation');
  expect(
    jsonField(jsonRecordField(steps[generate], 'env'), 'TURBO_TOKEN')
  ).toBe('');
  expect(
    jsonField(jsonRecordField(steps[generate], 'env'), 'PRODUCT_IDENTITY_MODE')
  ).toBe('fixture');
  expect(text(steps[generate], 'run')).toContain(
    'turbo run --framework-inference=false'
  );
  expect(jsonField(steps[generate], 'if')).toBe("inputs.workspace == 'true'");
  expect(jsonField(steps[save], 'if')).toBe(
    "inputs.workspace == 'true' && (steps.workspace-generation.outputs.changed == 'true' || (github.ref == 'refs/heads/main' && steps.generation.outputs.cache-matched-key == '')) && steps.generation.outputs.cache-hit != 'true'"
  );
});

test('only main can publish newly generated archives', () => {
  const steps = setupSteps(readFileSync(join(root, SETUP_ACTION), 'utf8'));
  const mise = steps.find((step) =>
    text(step, 'uses').startsWith('jdx/mise-action@')
  );
  expect(jsonField(withOf(mise), 'cache_save_post')).toBe(true);
  const generate = steps.find(
    (step) => text(step, 'name') === 'Restore generated workspace outputs'
  );
  expect(text(generate, 'run')).toContain('--summarize=true');
  const writer = steps.find(
    (step) => text(step, 'id') === 'workspace-generation'
  );
  expect(text(writer, 'if')).toBe(
    "inputs.workspace == 'true' && github.ref == 'refs/heads/main'"
  );
  expect(text(writer, 'run')).toContain("-name '*.tar.zst' -newer");
  expect(text(writer, 'run')).toContain('.turbo/runs');
  expect(text(writer, 'run')).toContain('changed=true');
});

// regression: verify-pr-saves-bun-download-cache
test('dependencies install straight from the registry without a bun download archive', () => {
  const archives = setupSteps(
    readFileSync(join(root, SETUP_ACTION), 'utf8')
  ).filter((step) => text(withOf(step), 'path') === '~/.bun/install/cache');
  expect(archives).toEqual([]);
});

test('no workflow calls an external secrets action', () => {
  for (const file of WORKFLOW_FILES)
    expect(
      readFileSync(join(root, '.github/workflows', file), 'utf8')
    ).not.toContain('secrets-action');
});
// regression: turbo-build-unhashed-inputs
test('build hashes its toolchain, shared compiler configs and output-affecting env', () => {
  const tasks = readTurboTasks(root);
  const build = present(tasks['build'], "tasks['build']");
  const offlineShell = present(
    tasks['@apps/stack#verify:worker-retirement'],
    "tasks['@apps/stack#verify:worker-retirement']"
  );
  expect(readRootTurbo(root).globalDependencies).toContain('mise.toml');
  for (const name of ['VITE_*', 'ANALYZE']) {
    expect(build.env).toContain(name);
  }
  for (const file of ['package.json', 'lingui.config.ts']) {
    expect(build.inputs).toContain(`$TURBO_ROOT$/${file}`);
  }
  for (const input of ['**/*.po', '**/*.mts', '.env.local']) {
    expect(build.inputs).toContain(input);
  }
  expect(offlineShell.dependsOn).toContain('@apps/stack#build');
  expect(offlineShell.inputs).not.toContain('dist/**');
});

const WORKFLOW_FILES = readdirSync(join(root, '.github/workflows')).filter(
  (f) => f.endsWith('.yml')
);
function hashedEnvNames(): Set<string> {
  const names = new Set<string>();
  const configs = [
    join(root, 'turbo.json'),
    ...workspaceDirectories(root).map((dir) => join(root, dir, 'turbo.json')),
  ];
  for (const path of configs) {
    if (!existsSync(path)) continue;
    const turbo: unknown = JSON.parse(readFileSync(path, 'utf8'));
    const tasks: JsonRecord = jsonRecordField(turbo, 'tasks') ?? {};
    for (const task of Object.values(tasks))
      for (const name of stringsOf(jsonField(task, 'env'))) names.add(name);
  }
  return names;
}

test('no workflow bypasses, redirects or narrows the Turbo remote cache', () => {
  for (const file of WORKFLOW_FILES) {
    const contents = readFileSync(
      join(root, '.github/workflows', file),
      'utf8'
    );
    expect(contents, file).not.toMatch(
      /--force|--no-cache|TURBO_FORCE|TURBO_API|TURBO_TEAM|TURBO_REMOTE_ONLY/
    );
    for (const match of contents.matchAll(/TURBO_CACHE=(\S+)/g))
      expect(match[1], file).toBe('local:rw,remote:rw');
  }
});

test('a workflow sets no hashed env except the profile', () => {
  const hashed = [...hashedEnvNames()];
  const matches = (name: string) =>
    hashed.some((entry) =>
      entry.endsWith('*') ? name.startsWith(entry.slice(0, -1)) : entry === name
    );
  for (const file of WORKFLOW_FILES) {
    const workflow = Bun.YAML.parse(
      readFileSync(join(root, '.github/workflows', file), 'utf8')
    );
    const env: JsonRecord = jsonRecordField(workflow, 'env') ?? {};
    expect(Object.keys(env).filter(matches), file).toEqual(
      Object.keys(env).includes('VERIFY_PROFILE') ? ['VERIFY_PROFILE'] : []
    );
  }
});

test('hosted coverage runs three suites with a single test worker each', () => {
  const step = jobSteps(
    suiteWorkflow('verify-coverage-and-formal-models'),
    'verify-nightly-coverage'
  ).find((item) => text(item, 'name') === 'verify-nightly:coverage');
  expect(jsonRecordField(step, 'env')).toMatchObject({
    VERIFY_COVERAGE_JOBS: '3',
    VERIFY_TEST_CONCURRENCY: '1',
    TURBO_LOG_ORDER: 'stream',
  });
});

test('a suite keeps the tasks it passed even when another of its tasks failed', () => {
  const inputs = setupSteps(
    readFileSync(
      join(root, '.github/actions/verification-inputs/action.yml'),
      'utf8'
    )
  );
  expect(inputs.map((step) => text(step, 'uses').split('@')[0])).toEqual([
    'actions/cache/restore',
  ]);
  const outputs = setupSteps(
    readFileSync(
      join(root, '.github/actions/verification-outputs/action.yml'),
      'utf8'
    )
  );
  const [prune, save] = outputs;
  expect(outputs).toHaveLength(2);
  expect(text(prune, 'run')).toEndWith(
    `prune-turbo-cache.ts .turbo/runs ${text(withOf(save), 'path')}`
  );
  expect(text(save, 'uses').split('@')[0]).toBe('actions/cache/save');
  expect(text(withOf(save), 'key')).toBe(text(withOf(inputs[0]), 'key'));
  const workflows = readdirSync(join(root, '.github/workflows'));
  let suites = 0;
  for (const file of workflows) {
    const workflow = Bun.YAML.parse(
      readFileSync(join(root, '.github/workflows', file), 'utf8')
    );
    for (const job of Object.keys(jsonRecordField(workflow, 'jobs') ?? {})) {
      const steps = jobSteps(workflow, job);
      const restore = steps.findIndex(
        (step) => text(step, 'uses') === './.github/actions/verification-inputs'
      );
      if (restore < 0) continue;
      suites++;
      const save = steps.findIndex(
        (step) =>
          text(step, 'uses') === './.github/actions/verification-outputs'
      );
      expect({ file, job, after: save > restore + 1 }).toEqual({
        file,
        job,
        after: true,
      });
      expect(text(steps[save], 'if')).toStartWith('${{ !cancelled() && ');
      expect(text(withOf(steps[save]), 'scope')).toBe(
        text(withOf(steps[restore]), 'scope')
      );
    }
  }
  expect(suites).toBeGreaterThan(5);
});

test('only Turbo decides whether a task hash is reusable across revisions', () => {
  const action = readFileSync(
    join(root, '.github/actions/verification-inputs/action.yml'),
    'utf8'
  );
  expect(action).toContain('path: .turbo/cache');
  expect(action).toContain('inputs.scope');
  expect(action).not.toMatch(/github.sha|cache-hit|workflow_sha/);
  expect(readRootTurbo(root).globalDependencies).toContain('mise.toml');
  const stack = JSON.parse(
    readFileSync(join(root, 'apps/stack/turbo.json'), 'utf8')
  );
  expect(jsonField(jsonField(stack, 'tasks'), 'test:fuzz')).toMatchObject({
    cache: false,
    passThroughEnv: ['*'],
  });
  const config = JSON.parse(readFileSync(join(root, 'turbo.json'), 'utf8'));
  expect(jsonField(config, 'globalEnv')).toEqual(
    expect.arrayContaining(['VERIFICATION_IMAGE', 'QUINT_REPLAY_TRACES'])
  );
  expect(
    jsonField(
      jsonField(jsonField(config, 'tasks'), '//#task:test:pbt:random'),
      'cache'
    )
  ).toBe(false);
});
