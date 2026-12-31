import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { isRecord } from './json-narrow';
import {
  fieldOf,
  listItems,
  parseWorkflowYaml,
  recordEntries,
} from './workflow-yaml';
import { readYamlFixture, valueAt } from './yaml-fixture';

function budgetCommand(file: string): string {
  const workflow = parseWorkflowYaml(
    readFileSync(
      join(import.meta.dirname, '../../../../.github/workflows', file),
      'utf8'
    ),
    file
  );
  const commands = recordEntries(workflow['jobs'], 'jobs')
    .filter(
      ([id, job]) =>
        id !== 'verify-nightly-admission' &&
        isRecord(job) &&
        Array.isArray(job['steps'])
    )
    .map(([, job]) => listItems(fieldOf(job, 'steps'), 'steps')[0]);
  for (const command of commands) expect(fieldOf(command, 'id')).toBe('budget');
  const run = fieldOf(commands[0], 'run');
  return typeof run === 'string' ? run : '';
}

const tail = (shell: string) => shell.slice(shell.indexOf('created_epoch='));

function stageEnv(dir: string) {
  return {
    ...process.env,
    GH_EVENT: 'pull_request',
    PATH: dir + ':' + process.env['PATH'],
    CREATED: '2000-01-01T00:00:00Z',
    STAGE_SECONDS: '180',
    SHARED_STARTED: '',
    SHARED_CREATED_AT: '',
    VERIFY_PROFILE: 'release',
    GITHUB_RUN_ID: '1',
    GITHUB_RUN_ATTEMPT: '1',
    GITHUB_REPOSITORY: 'owner/repo',
    RUNNER_TEMP: dir,
    GITHUB_ENV: join(dir, 'env'),
    GITHUB_PATH: join(dir, 'path'),
    GITHUB_OUTPUT: join(dir, 'output'),
    GITHUB_STEP_SUMMARY: join(dir, 'summary'),
  };
}

type StageEnv = ReturnType<typeof stageEnv>;

function runBudget(
  command: string,
  env: NodeJS.ProcessEnv,
  cwd?: string
): number | null {
  return spawnSync('bash', ['-c', command], { env, cwd }).status;
}

function expectIncompleteAtAdmission(command: string, env: StageEnv): void {
  expect(runBudget(command, env)).toBe(1);
  expect(readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8')).toMatch(
    /Verification incomplete at job admission: \d+s elapsed since this attempt started \(budget: 180s\)/
  );
}

function expectRetriedAdmission(
  command: string,
  env: StageEnv,
  dir: string
): void {
  writeFileSync(env.GITHUB_ENV, '');
  writeFileSync(
    join(dir, 'gh'),
    '#!/bin/sh\nif mkdir "$RUNNER_TEMP/first" 2>/dev/null; then exit 124; fi\necho "$CREATED"\n'
  );
  env.CREATED = '2099-01-01T00:00:00Z';
  expect(runBudget(command, env)).toBe(0);
  expect(readFileSync(env.GITHUB_ENV, 'utf8')).toBe(
    'CI_STAGE_DEADLINE=4070908980\n'
  );
  expect(readFileSync(env.GITHUB_OUTPUT, 'utf8').split('\n')).toContain(
    'utc_day=47117'
  );
}

function expectSharedCutoff(
  commands: readonly string[],
  env: StageEnv,
  dir: string
): void {
  writeFileSync(join(dir, 'gh'), '#!/bin/sh\nexit 124\n');
  for (const command of commands) {
    const shared = {
      ...env,
      SHARED_CREATED_AT: env.CREATED,
      GITHUB_JOB: 'verify-nightly-end',
    };
    expect(runBudget(command, shared)).toBe(0);
    shared.SHARED_CREATED_AT = '2000-01-01T00:00:00Z';
    expect(runBudget(command, shared)).toBe(1);
  }
}

function expectShellDeadline(dir: string, env: StageEnv): void {
  const shell = join(dir, 'ci-budget/ci-budget-shell');
  const body = join(dir, 'body');
  writeFileSync(body, 'exit 7');
  expect(
    spawnSync(shell, [body], { env: { ...env, CI_STAGE_DEADLINE: '1' } }).status
  ).toBe(124);
  expect(
    spawnSync(shell, [body], {
      env: { ...env, CI_STAGE_DEADLINE: '4070908980' },
    }).status
  ).toBe(7);
}

test('every stage spends one deadline across queues and sequential jobs', () => {
  const command = budgetCommand('health.yml');
  const nightly = budgetCommand('verify-nightly.yml');
  expect(tail(nightly)).toBe(tail(command));
  const dir = mkdtempSync(join(tmpdir(), 'ci-budget-'));
  try {
    writeFileSync(join(dir, 'gh'), '#!/bin/sh\necho "$CREATED"\n', {
      mode: 0o755,
    });
    const env = stageEnv(dir);
    expectIncompleteAtAdmission(command, env);
    // regression: workflow-admission-metadata-timeout
    expectRetriedAdmission(command, env, dir);
    // regression: nightly-matrix-admission-metadata-timeout
    expectSharedCutoff([nightly], env, dir);
    const shared = budgetCommand('ui-quality.yml');
    expect(
      runBudget(shared, { ...env, SHARED_STARTED: '1/' + env.CREATED })
    ).toBe(0);
    expect(
      runBudget(shared, { ...env, SHARED_STARTED: '2/' + env.CREATED })
    ).toBe(124);
    expectShellDeadline(dir, env);
  } finally {
    removeTree(dir);
  }
});

test('a job admitted too late still has its default shell for the steps that always run', () => {
  // regression: nightly-gate-default-shell-missing-after-late-admission
  for (const file of [
    'health.yml',
    'ui-quality.yml',
    'verify-nightly.yml',
    'verify-nightly-visual.yml',
  ]) {
    const dir = mkdtempSync(join(tmpdir(), 'ci-budget-late-'));
    try {
      writeFileSync(join(dir, 'gh'), '#!/bin/sh\necho "$CREATED"\n', {
        mode: 0o755,
      });
      const env = {
        ...stageEnv(dir),
        SHARED_CREATED_AT: '2000-01-01T00:00:00Z',
      };
      expect(runBudget(budgetCommand(file), env)).toBe(1);
      expect(readFileSync(env.GITHUB_PATH, 'utf8')).toBe(
        `${join(dir, 'ci-budget')}\n`
      );
      const deadline = readFileSync(env.GITHUB_ENV, 'utf8').match(
        /^CI_STAGE_DEADLINE=(\d+)\n$/
      )?.[1];
      expect(['946684860', '946684980']).toContain(deadline ?? '');
      const body = join(dir, 'body');
      writeFileSync(body, 'exit 0');
      const later = spawnSync(join(dir, 'ci-budget/ci-budget-shell'), [body], {
        env: { ...env, CI_STAGE_DEADLINE: deadline },
      });
      expect(later.status).toBe(124);
      expect(later.stdout.toString()).toContain(
        'The workflow deadline expired.'
      );
    } finally {
      removeTree(dir);
    }
  }
});

test('a rerun gets a fresh budget from its own attempt start', () => {
  // regression: ci-budget-rerun-charged-for-earlier-attempts
  const dir = mkdtempSync(join(tmpdir(), 'ci-budget-rerun-'));
  try {
    writeFileSync(
      join(dir, 'gh'),
      [
        '#!/bin/sh',
        'echo "$@" >> "$RUNNER_TEMP/gh-calls"',
        'case "$*" in',
        '  */attempts/2*) echo "$ATTEMPT_STARTED" ;;',
        '  *) echo "2000-01-01T00:00:00Z" ;;',
        'esac',
        '',
      ].join('\n'),
      { mode: 0o755 }
    );
    const env = {
      ...stageEnv(dir),
      GITHUB_RUN_ATTEMPT: '2',
      ATTEMPT_STARTED: '2099-01-01T00:00:00Z',
    };
    for (const file of ['ui-quality.yml', 'health.yml']) {
      const command = budgetCommand(file);
      expect(command).toContain('/attempts/$GITHUB_RUN_ATTEMPT');
      writeFileSync(join(dir, 'env'), '');
      expect(runBudget(command, env)).toBe(0);
      expect(readFileSync(env.GITHUB_ENV, 'utf8')).toContain(
        'CI_STAGE_DEADLINE=4070908980\n'
      );
    }
    expect(readFileSync(join(dir, 'gh-calls'), 'utf8')).toContain(
      'repos/owner/repo/actions/runs/1/attempts/2'
    );
    env.ATTEMPT_STARTED = '2000-01-01T00:00:00Z';
    expect(runBudget(budgetCommand('health.yml'), env)).toBe(1);
  } finally {
    removeTree(dir);
  }
});

test('nightly admission reads the attempt start, not the run creation', () => {
  const source = readFileSync(
    join(
      import.meta.dirname,
      '../../../../.github/workflows/verify-nightly.yml'
    ),
    'utf8'
  );
  expect(source).toContain('/attempts/$GITHUB_RUN_ATTEMPT');
  expect(source).not.toMatch(/runs\/\$GITHUB_RUN_ID" --jq/);
});

test('nightly admission reserves cancellation time after a stalled gate shard', () => {
  // regression: nightly-cancellation-overruns-ceiling
  const dir = mkdtempSync(join(tmpdir(), 'nightly-cutoff-'));
  try {
    const created = '2026-11-26T19:20:20Z';
    const epoch = Date.parse(created) / 1000;
    const env = {
      ...process.env,
      PATH: dir + ':' + process.env['PATH'],
      SHARED_CREATED_AT: created,
      RUNNER_TEMP: dir,
      GITHUB_ENV: join(dir, 'env'),
      GITHUB_PATH: join(dir, 'path'),
      GITHUB_STEP_SUMMARY: join(dir, 'summary'),
    };
    writeFileSync(
      join(dir, 'date'),
      `#!/bin/sh\nif [ "$1" = "-d" ]; then echo ${epoch}; else echo ${epoch + 39 * 60}; fi\n`,
      { mode: 0o755 }
    );
    for (const file of ['verify-nightly.yml']) {
      const source = readFileSync(
        join(import.meta.dirname, '../../../../.github/workflows', file),
        'utf8'
      );
      const seconds = source.match(
        /STAGE_SECONDS: ['"](?:\$\{\{ inputs.profile == 'nightly' && )?(\d+)/
      )?.[1];
      expect(Number(seconds)).toBe(39 * 60);
      const result = spawnSync('bash', ['-c', budgetCommand(file)], {
        env: { ...env, STAGE_SECONDS: seconds },
      });
      expect(result.status).toBe(1);
      expect(result.stdout.toString()).toContain(
        '2340s elapsed since this attempt started'
      );
    }
  } finally {
    removeTree(dir);
  }
});

test('Nightly workers leave two minutes for verdict publication', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nightly-reserve-'));
  try {
    const env = {
      ...stageEnv(dir),
      VERIFY_PROFILE: 'nightly',
      STAGE_SECONDS: '2340',
      SHARED_CREATED_AT: '2099-01-01T00:00:00Z',
    };
    for (const file of ['verify-nightly.yml']) {
      writeFileSync(env.GITHUB_ENV, '');
      expect(
        runBudget(budgetCommand(file), { ...env, GITHUB_JOB: 'worker' })
      ).toBe(0);
      expect(readFileSync(env.GITHUB_ENV, 'utf8')).toContain(
        'CI_STAGE_DEADLINE=4070911020'
      );
    }
    writeFileSync(env.GITHUB_ENV, '');
    expect(
      runBudget(budgetCommand('verify-nightly.yml'), {
        ...env,
        GITHUB_JOB: 'verify-nightly-end',
      })
    ).toBe(0);
    expect(readFileSync(env.GITHUB_ENV, 'utf8')).toContain(
      'CI_STAGE_DEADLINE=4070911140'
    );
  } finally {
    removeTree(dir);
  }
});

test('both promotion paths require deployed opening controls and a boot module', () => {
  const jobs = ['release-promote', 'release-promote-migration'];
  const workflow = readYamlFixture(
    join(import.meta.dir, '../../../../.github/workflows/deploy.yml')
  );
  const checks = jobs.map((job) =>
    listItems(valueAt(workflow, 'jobs', job, 'steps'), 'promotion steps').at(-1)
  );
  expect(checks[0]).toEqual(checks[1]);
  expect(fieldOf(checks[0], 'if')).toBe(
    "steps.order.outputs.superseded != 'true'"
  );
  const command = fieldOf(checks[0], 'run');
  if (
    typeof command !== 'string' ||
    !command.includes('timeout "$remaining" curl')
  )
    throw new Error('Missing deployed UI check');
  expect(command).toContain('https://www.$PRODUCT_DOMAIN/');
  const layout = (name: string) =>
    `<template id="fresh-landing-${name}"><nav><button></button></nav></template>`;
  const app =
    layout('compact') +
    layout('wide') +
    '<script type="module" src="/app.js"></script>';
  const check = (html: string, deadline = '4102444800') =>
    spawnSync(
      'bash',
      [
        '-c',
        `curl(){ printf '%s' "$HTML"; }; timeout(){ shift; "$@"; }; ${command}`,
      ],
      {
        env: {
          PATH: process.env['PATH'],
          PRODUCT_DOMAIN: 'example.test',
          RELEASE_DEADLINE: deadline,
          HTML: html,
        },
      }
    ).status;
  expect(check(app)).toBe(0);
  expect(check(app, '1')).toBe(1);
  for (const part of [
    '<button>',
    layout('wide'),
    layout('compact'),
    'type="module"',
  ])
    expect(check(app.replace(part, ''))).toBe(1);
});
