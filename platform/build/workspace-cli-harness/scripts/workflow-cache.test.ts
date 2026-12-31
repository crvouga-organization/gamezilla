import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import {
  type JsonRecord,
  jsonField,
  jsonRecordField,
  jsonString,
  requiredNumber,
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

function nightlyWorkflow(): unknown {
  return Bun.YAML.parse(
    readFileSync(join(root, '.github/workflows/verify-nightly.yml'), 'utf8')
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
    const workflow = Bun.YAML.parse(
      readFileSync(join(root, '.github/workflows/verify-nightly.yml'), 'utf8')
    );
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
  const random = jobSteps(nightlyWorkflow(), 'verify-nightly-random').find(
    (step) => text(step, 'name') === 'verify-nightly:random'
  );
  const env = jsonRecordField(random, 'env');
  expect(jsonField(env, 'TURBO_CONCURRENCY')).toBe('1');
  expect(jsonField(env, 'PBT_CONCURRENCY')).toBe('1');
});

function parallelOf(job: unknown): number {
  return requiredNumber(jsonField(job, 'strategy'), 'max-parallel');
}

function nightlyMaximum(jobs: JsonRecord): number {
  return (
    parallelOf(
      present(
        jobs['verify-nightly-gate-shards'],
        "jobs['verify-nightly-gate-shards']"
      )
    ) +
    parallelOf(
      present(jobs['verify-nightly-browser'], "jobs['verify-nightly-browser']")
    ) +
    parallelOf(
      present(
        jobs['verify-nightly-coverage'],
        "jobs['verify-nightly-coverage']"
      )
    ) +
    Math.max(
      parallelOf(
        present(jobs['verify-nightly-random'], "jobs['verify-nightly-random']")
      ),
      1
    )
  );
}

// regression: nightly-visual-queued-partitions
// regression: nightly-gate-two-runner-deadline
// regression: nightly-gate-serial-task-execution
// regression: nightly-matrices-block-production-startup
test('a full Nightly leaves at least six account runners for Release and pull requests', () => {
  const jobs = present(jsonRecordField(nightlyWorkflow(), 'jobs'), 'jobs');
  expect(
    jsonField(
      present(
        jobs['verify-nightly-performance'],
        "jobs['verify-nightly-performance']"
      ),
      'needs'
    )
  ).toEqual(['verify-nightly-admission', 'verify-nightly-random']);
  expect(nightlyMaximum(jobs)).toBeLessThanOrEqual(14);
  expect(
    jsonRecordField(jsonField(jobs, 'verify-nightly-gate-start'), 'env')
  ).toMatchObject({ VERIFY_CONCURRENCY: '4', VERIFY_SHARDS: '8' });
});

function visualWorkflow(): unknown {
  return Bun.YAML.parse(
    readFileSync(
      join(root, '.github/workflows/verify-nightly-visual.yml'),
      'utf8'
    )
  );
}

function scheduledMinute(workflow: unknown): number {
  const schedule = listField(jsonField(workflow, 'on'), 'schedule');
  expect(schedule).toHaveLength(1);
  const [minute, hour, ...rest] = text(schedule[0], 'cron').split(' ');
  expect(rest).toEqual(['*', '*', '*']);
  return Number(hour) * 60 + Number(minute);
}

// regression: nightly-visual-after-gate-exceeds-mandate
test('Nightly visual checks leave six account runners and start after Verify Nightly ends', () => {
  const jobs = present(jsonRecordField(visualWorkflow(), 'jobs'), 'jobs');
  expect(Object.keys(jobs).sort()).toEqual([
    'verify-nightly-admission',
    'verify-nightly-visual',
  ]);
  expect(
    parallelOf(
      present(jobs['verify-nightly-visual'], "jobs['verify-nightly-visual']")
    )
  ).toBeLessThanOrEqual(14);
  const budgets = JSON.parse(
    readFileSync(
      join(root, 'platform/build/workspace-cli-harness/ci-budgets.json'),
      'utf8'
    )
  );
  const nightlyCeiling = requiredNumber(
    jsonField(jsonField(budgets, 'stages'), 'nightly'),
    'ceilingSeconds'
  );
  const gap =
    (scheduledMinute(visualWorkflow()) -
      scheduledMinute(nightlyWorkflow()) +
      24 * 60) %
    (24 * 60);
  expect(gap * 60).toBeGreaterThanOrEqual(nightlyCeiling);
  expect(gap * 60).toBeLessThan(2 * nightlyCeiling);
});

test('Verification enforces read/write after secrets injection', () => {
  const workflow = readFileSync(
    join(root, '.github/workflows/verify-nightly.yml'),
    'utf8'
  );
  expect(workflow).toContain(
    'secrets-run.ts --fixture -- env TURBO_CACHE=local:rw,remote:rw TURBO_CONCURRENCY='
  );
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
  const pr = Bun.YAML.parse(
    readFileSync(join(root, '.github/workflows/verify-pr.yml'), 'utf8')
  );
  expect(jsonField(jsonRecordField(pr, 'env'), 'TURBO_CACHE_DIR')).toBe(
    jsonField(jsonRecordField(steps[generate], 'env'), 'TURBO_CACHE_DIR')
  );
  expect(text(steps[generate], 'run')).toContain(
    'turbo run --framework-inference=false'
  );
  expect(jsonField(steps[generate], 'if')).toBe("inputs.workspace == 'true'");
  expect(jsonField(steps[save], 'if')).toBe(
    "inputs.workspace == 'true' && (steps.pr-generation.outputs.changed == 'true' || (github.ref == 'refs/heads/main' && steps.generation.outputs.cache-matched-key == '')) && steps.generation.outputs.cache-hit != 'true'"
  );
});

test('only main and the first PR shard publish newly generated archives', () => {
  const steps = setupSteps(readFileSync(join(root, SETUP_ACTION), 'utf8'));
  const mise = steps.find((step) =>
    text(step, 'uses').startsWith('jdx/mise-action@')
  );
  expect(jsonField(withOf(mise), 'cache_save_post')).toBe(true);
  const generate = steps.find(
    (step) => text(step, 'name') === 'Restore generated workspace outputs'
  );
  expect(text(generate, 'run')).toContain('--summarize=true');
  const writer = steps.find((step) => text(step, 'id') === 'pr-generation');
  expect(text(writer, 'if')).toBe(
    "inputs.workspace == 'true' && (github.ref == 'refs/heads/main' || (github.event_name == 'pull_request' && startsWith(env.VERIFY_PR_SHARD, '1/')))"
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
  for (const file of [
    'deploy.yml',
    'health.yml',
    'ops.yml',
    'verify-nightly.yml',
    'verify-pr.yml',
  ]) {
    const contents = readFileSync(
      join(root, '.github/workflows', file),
      'utf8'
    );
    expect(contents).not.toContain('secrets-action');
  }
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

const WORKFLOW_FILES = [
  'deploy.yml',
  'health.yml',
  'ops.yml',
  'verify-nightly.yml',
  'verify-pr.yml',
];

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

test('a workflow sets no hashed env except the pull request range and the profile', () => {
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
      file === 'verify-pr.yml'
        ? ['PR_BASE', 'PR_HEAD', 'VERIFY_PROFILE']
        : file === 'verify-nightly.yml'
          ? ['VERIFY_PROFILE']
          : []
    );
  }
});

test('hosted coverage runs three suites with a single test worker each', () => {
  const step = jobSteps(nightlyWorkflow(), 'verify-nightly-coverage').find(
    (item) => text(item, 'name') === 'verify-nightly:coverage'
  );
  expect(jsonRecordField(step, 'env')).toMatchObject({
    VERIFY_COVERAGE_JOBS: '3',
    VERIFY_TEST_CONCURRENCY: '1',
    TURBO_LOG_ORDER: 'stream',
  });
});

test('PR checks read only the incremental compiler state published from main', () => {
  const workflow = (file: string) =>
    Bun.YAML.parse(readFileSync(join(root, '.github/workflows', file), 'utf8'));
  const warm = workflow('monitors.yml');
  const job = jsonField(jsonField(warm, 'jobs'), 'monitors-typecheck-cache');
  expect(text(job, 'if')).toContain("github.ref == 'refs/heads/main'");
  const steps = jobSteps(warm, 'monitors-typecheck-cache');
  const writer = steps.find((step) =>
    text(step, 'uses').startsWith('actions/cache@')
  );
  const paths = [
    'apps/*/.cache/tc.tsbuildinfo',
    'product/*/*-harness/.cache/tc.tsbuildinfo',
    'product/games/*/*-harness/.cache/tc.tsbuildinfo',
    'product/*/*-client/.cache/tc.tsbuildinfo',
    'product/games/*/*-client/.cache/tc.tsbuildinfo',
  ];
  expect(text(withOf(writer), 'path').trim().split('\n')).toEqual(paths);
  const prefix = text(withOf(writer), 'restore-keys');
  expect(prefix).toStartWith('tc-v1-');
  expect(text(withOf(writer), 'key')).toBe(prefix + '${{ github.sha }}');
  expect(text(steps.at(-1), 'run')).toContain('turbo run tc ');
  const pr = workflow('verify-pr.yml');
  for (const id of ['verify-shards', 'verify-end']) {
    const caches = jobSteps(pr, id).filter((step) =>
      text(step, 'uses').startsWith('actions/cache')
    );
    expect(caches).toHaveLength(1);
    const reader = caches[0];
    expect(text(reader, 'uses')).toStartWith('actions/cache/restore@');
    expect(text(withOf(reader), 'path')).toBe(text(withOf(writer), 'path'));
    expect(text(withOf(reader), 'restore-keys')).toBe(prefix);
    expect(text(withOf(reader), 'key')).toBe(prefix + '${{ env.PR_BASE }}');
  }
});
