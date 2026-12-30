// @io-wall-ok network clock
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { isolateGitFixtures } from '@platform/workspace-cli-harness/test-git';
import {
  optionalOf,
  requireArray,
  requireRecord,
  requireString,
} from './checked-json';
import { stepsIn } from './workflow-shape';

isolateGitFixtures();

const ROOT = join(import.meta.dirname, '../../../..');

test.each(['rollback', 'promote', 'recover'])(
  'the sparse %s checkout runs in Node without installed workspace dependencies',
  (script) => {
    const jobs = requireRecord(
      requireRecord(
        Bun.YAML.parse(
          readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8')
        ),
        'deploy workflow'
      )['jobs'],
      'deploy workflow jobs'
    );
    const checkout = stepsIn(jobs['deploy-rollback'], 'deploy-rollback').find(
      (step) => step.uses?.startsWith('actions/checkout@')
    );
    const sparse = optionalOf(checkout?.with?.['sparse-checkout'], (value) =>
      requireString(value, 'sparse-checkout')
    );
    expect(sparse).toBeDefined();
    const cache = join(ROOT, '.cache');
    mkdirSync(cache, { recursive: true });
    const fixture = mkdtempSync(join(cache, 'rollback-checkout-'));
    try {
      for (const path of sparse?.trim().split(/\s+/) ?? []) {
        const target = join(fixture, path);
        mkdirSync(dirname(target), { recursive: true });
        cpSync(join(ROOT, path), target);
      }
      const result = Bun.spawnSync(
        [
          'node',
          '--permission',
          `--allow-fs-read=${fixture}`,
          join(
            fixture,
            `product/infrastructure/infra-server/scripts/${script}.ts`
          ),
        ],
        {
          cwd: fixture,
          env: { PATH: process.env['PATH'], GITHUB_ACTIONS: 'false' },
          stdout: 'pipe',
          stderr: 'pipe',
        }
      );
      expect(result.exitCode).not.toBe(0);
      expect(result.stderr.toString()).toContain('Release workflow on main');
    } finally {
      removeTree(fixture, { whenLocked: 'leave' });
    }
  }
);

// regression: integrity-checkout-stall-spent-the-release-budget
test('release checkout aborts a silent git fetch stall so the retry can finish inside the budget', () => {
  const deploy = requireRecord(
    Bun.YAML.parse(
      readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8')
    ),
    'deploy workflow'
  );
  const env = requireRecord(deploy['env'], 'deploy workflow env');
  expect(env['GIT_HTTP_LOW_SPEED_LIMIT']).toBe('1000');
  expect(env['GIT_HTTP_LOW_SPEED_TIME']).toBe('20');

  const cache = join(ROOT, '.cache');
  mkdirSync(cache, { recursive: true });
  const fixture = mkdtempSync(join(cache, 'release-checkout-stall-'));
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch() {
      return new Promise(() => {});
    },
  });
  try {
    expect(spawnSync('git', ['init', '-q'], { cwd: fixture }).status).toBe(0);
    const started = Date.now();
    const stalled = spawnSync(
      'git',
      [
        'fetch',
        '--depth=1',
        `http://127.0.0.1:${String(server.port)}/repo`,
        'HEAD',
      ],
      {
        cwd: fixture,
        env: {
          ...process.env,
          GIT_HTTP_LOW_SPEED_LIMIT: '1000',
          GIT_HTTP_LOW_SPEED_TIME: '2',
        },
        timeout: 8_000,
      }
    );
    expect(stalled.status).not.toBe(0);
    expect(Date.now() - started).toBeLessThan(6_000);
    expect(stalled.stderr.toString()).toMatch(/too slow/i);
  } finally {
    server.stop(true);
    removeTree(fixture, { whenLocked: 'leave' });
  }
});

function namedCheckoutStep() {
  const deploy = requireRecord(
    Bun.YAML.parse(
      readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8')
    ),
    'deploy workflow'
  );
  const jobs = requireRecord(deploy['jobs'], 'deploy workflow jobs');
  const checkout = (id: string) =>
    stepsIn(jobs[id], id).find(
      (step) => step.name === 'Check out the release tree'
    );
  return { jobs, checkout };
}

function checkoutEnv(id: string) {
  const { jobs } = namedCheckoutStep();
  const job = requireRecord(jobs[id], id);
  const jobSteps = requireArray(job['steps'], `${id} steps`);
  const checkoutRecord = jobSteps
    .map((entry, index) => requireRecord(entry, `${id} step ${index}`))
    .find((entry) => entry['name'] === 'Check out the release tree');
  return requireRecord(checkoutRecord?.['env'], `${id} checkout env`);
}

function writeTinyOrigin(origin: string): string {
  mkdirSync(join(origin, 'docs/competitive-intelligence/images'), {
    recursive: true,
  });
  mkdirSync(join(origin, 'docs/audits/bdd/evidence'), { recursive: true });
  writeFileSync(join(origin, 'package.json'), '{"name":"release-checkout"}\n');
  writeFileSync(
    join(origin, 'docs/competitive-intelligence/images/skip.bin'),
    'skip'
  );
  writeFileSync(join(origin, 'docs/audits/bdd/evidence/skip.bin'), 'skip');
  expect(spawnSync('git', ['init', '-q'], { cwd: origin }).status).toBe(0);
  expect(spawnSync('git', ['add', '.'], { cwd: origin }).status).toBe(0);
  expect(
    spawnSync(
      'git',
      ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init'],
      { cwd: origin }
    ).status
  ).toBe(0);
  return spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: origin,
    encoding: 'utf8',
  }).stdout.trim();
}

test('release data skips bulky documentation while integrity scans the full tree', () => {
  const { checkout } = namedCheckoutStep();
  const integrity = checkout('release-integrity');
  expect(integrity?.uses).toBeUndefined();
  expect(integrity?.run).toContain(
    'git -C "$workspace" checkout --progress -B main FETCH_HEAD'
  );
  expect(integrity?.run).not.toContain('sparse-checkout');
  expect(integrity?.run).toContain(
    'config --local --unset-all http.https://github.com/.extraheader'
  );
  expect(integrity?.run).not.toContain('|| true');
  for (const id of ['release-data', 'release-indexes']) {
    const step = checkout(id);
    expect(step?.uses, id).toBeUndefined();
    expect(step?.run, id).toContain(
      "sparse-checkout set --no-cone '/*' '!/docs/competitive-intelligence/images/' '!/docs/audits/bdd/evidence/'"
    );
    expect(step?.run, id).toContain(
      'config --local --unset-all http.https://github.com/.extraheader'
    );
    expect(step?.run, id).not.toContain('|| true');
  }
});

function assertBoundedCheckoutScript(script: string, id: string): void {
  expect(script).toContain(
    'timeout --kill-after=5 "$CHECKOUT_TIMEOUT_SECONDS"'
  );
  expect(script).toContain('CHECKOUT_ATTEMPTS');
  expect(script).not.toContain('--filter=blob:none');
  const env = checkoutEnv(id);
  expect(env['CHECKOUT_TIMEOUT_SECONDS']).toBe('20');
  expect(env['CHECKOUT_ATTEMPTS']).toBe('2');
}

function runCheckoutScript(input: {
  readonly scriptPath: string;
  readonly fixture: string;
  readonly remote: string;
  readonly sha: string;
  readonly timeoutSeconds: string;
  readonly attempts: string;
}) {
  return spawnSync('bash', [input.scriptPath], {
    cwd: input.fixture,
    env: {
      ...process.env,
      CHECKOUT_REMOTE: input.remote,
      CHECKOUT_TIMEOUT_SECONDS: input.timeoutSeconds,
      CHECKOUT_ATTEMPTS: input.attempts,
      GITHUB_SHA: input.sha,
      GITHUB_WORKSPACE: input.fixture,
      GIT_HTTP_LOW_SPEED_LIMIT: '1000',
      GIT_HTTP_LOW_SPEED_TIME: '20',
    },
    timeout: 15_000,
  });
}

// regression: data-checkout-blob-stall-spent-the-release-budget
test('release data checkout aborts a stalled blob fetch and retries inside the job budget', () => {
  const script = requireString(
    namedCheckoutStep().checkout('release-data')?.run,
    'release data checkout'
  );
  assertBoundedCheckoutScript(script, 'release-data');

  const cache = join(ROOT, '.cache');
  mkdirSync(cache, { recursive: true });
  const fixture = mkdtempSync(join(cache, 'release-data-checkout-'));
  const scriptPath = join(
    cache,
    `release-data-checkout-${String(process.pid)}.sh`
  );
  const origin = mkdtempSync(join(cache, 'release-data-origin-'));
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch() {
      return new Promise(() => {});
    },
  });
  try {
    writeFileSync(scriptPath, script);
    const started = Date.now();
    const stalled = runCheckoutScript({
      scriptPath,
      fixture,
      remote: `http://127.0.0.1:${String(server.port)}/repo.git`,
      sha: '0'.repeat(40),
      timeoutSeconds: '2',
      attempts: '1',
    });
    expect(stalled.status).not.toBe(0);
    expect(Date.now() - started).toBeLessThan(8_000);

    const checked = runCheckoutScript({
      scriptPath,
      fixture,
      remote: `file://${origin}`,
      sha: writeTinyOrigin(origin),
      timeoutSeconds: '20',
      attempts: '2',
    });
    expect(checked.status, checked.stderr.toString()).toBe(0);
    expect(readFileSync(join(fixture, 'package.json'), 'utf8')).toContain(
      '"name"'
    );
    expect(
      spawnSync('test', [
        '!',
        '-e',
        join(fixture, 'docs/competitive-intelligence/images/skip.bin'),
      ]).status
    ).toBe(0);
  } finally {
    server.stop(true);
    removeTree(fixture, { whenLocked: 'leave' });
    removeTree(origin, { whenLocked: 'leave' });
    removeTree(scriptPath, { whenLocked: 'leave' });
  }
}, 15_000);

// regression: integrity-checkout-slow-fetch-spent-the-release-budget
test('integrity checkout aborts a fetch that outlasts the wall clock and retries inside the job budget', () => {
  const script = requireString(
    namedCheckoutStep().checkout('release-integrity')?.run,
    'release integrity checkout'
  );
  assertBoundedCheckoutScript(script, 'release-integrity');

  const cache = join(ROOT, '.cache');
  mkdirSync(cache, { recursive: true });
  const fixture = mkdtempSync(join(cache, 'release-integrity-checkout-'));
  const scriptPath = join(
    cache,
    `release-integrity-checkout-${String(process.pid)}.sh`
  );
  const origin = mkdtempSync(join(cache, 'release-integrity-origin-'));
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch() {
      return new Promise(() => {});
    },
  });
  try {
    writeFileSync(scriptPath, script);
    const started = Date.now();
    const stalled = runCheckoutScript({
      scriptPath,
      fixture,
      remote: `http://127.0.0.1:${String(server.port)}/repo.git`,
      sha: '0'.repeat(40),
      timeoutSeconds: '2',
      attempts: '1',
    });
    expect(stalled.status).not.toBe(0);
    expect(Date.now() - started).toBeLessThan(8_000);

    const sha = writeTinyOrigin(origin);
    const checked = runCheckoutScript({
      scriptPath,
      fixture,
      remote: `file://${origin}`,
      sha,
      timeoutSeconds: '20',
      attempts: '2',
    });
    expect(checked.status, checked.stderr.toString()).toBe(0);
    expect(readFileSync(join(fixture, 'package.json'), 'utf8')).toContain(
      '"name"'
    );
    expect(
      spawnSync('test', [
        '-e',
        join(fixture, 'docs/competitive-intelligence/images/skip.bin'),
      ]).status
    ).toBe(0);
  } finally {
    server.stop(true);
    removeTree(fixture, { whenLocked: 'leave' });
    removeTree(origin, { whenLocked: 'leave' });
    removeTree(scriptPath, { whenLocked: 'leave' });
  }
}, 15_000);

test('release indexes checks commit order before checkout so superseded commits release the lock immediately', () => {
  const deploy = requireRecord(
    Bun.YAML.parse(
      readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8')
    ),
    'deploy workflow'
  );
  const jobs = requireRecord(deploy['jobs'], 'deploy workflow jobs');
  const steps = stepsIn(jobs['release-indexes'], 'release-indexes');
  const orderIndex = steps.findIndex((step) =>
    step.name?.includes('still the head of main')
  );
  const checkoutIndex = steps.findIndex(
    (step) => step.name === 'Check out the release tree'
  );
  expect(orderIndex).toBeGreaterThanOrEqual(0);
  expect(checkoutIndex).toBeGreaterThan(orderIndex);
  for (const step of steps.slice(checkoutIndex)) {
    expect(step.if, step.name ?? step.uses ?? 'step').toContain(
      "steps.order.outputs.superseded != 'true'"
    );
  }
});
