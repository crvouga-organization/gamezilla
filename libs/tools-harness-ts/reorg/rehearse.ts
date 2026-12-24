#!/usr/bin/env bun
// @io-wall-ok clock environment filesystem process
import { spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, rmSync, writeSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  openRehearsal,
  removeRehearsal,
  resetRehearsal,
  resolveScratch,
} from './rehearsal-worktree';
import { listFiles, repositoryRoot } from './repository';

const STEP_TIMEOUT_MS = 45 * 60 * 1000;
const UNQUEUED = { CI: 'true' };
const PULL_REQUEST_STAGE = { ...UNQUEUED, VERIFY_CI_STAGE: 'pr' };

interface Step {
  readonly name: string;
  readonly command: (run: Run) => readonly string[] | undefined;
  readonly env?: Readonly<Record<string, string>>;
  readonly stopsRun?: boolean;
}

interface Run {
  readonly directory: string;
  readonly logs: string;
  readonly overrides: readonly string[];
  readonly registry: readonly string[];
}

interface Outcome {
  readonly step: string;
  readonly result: 'PASS' | 'FAIL' | 'NOT RUN';
  readonly seconds: number;
  readonly log: string;
}

function workspaceTool(
  { directory }: Run,
  path: string,
  ...args: readonly string[]
): readonly string[] | undefined {
  const [engine] = listFiles(
    directory,
    '--',
    ':(glob)**/reorg/completeness-check.ts'
  );
  return engine === undefined
    ? undefined
    : [join(dirname(dirname(engine)), path), ...args];
}

const STEPS: readonly Step[] = [
  { name: 'install', command: () => ['install', '--frozen-lockfile'] },
  {
    name: 'reorg-check',
    command: ({ overrides }) => ['run', 'reorg', '--check', ...overrides],
  },
  {
    name: 'reorg-write',
    stopsRun: true,
    command: ({ overrides }) => [
      'run',
      'reorg',
      '--write',
      '--purge-ignored',
      '--no-install',
      '--no-generate',
      '--no-format',
      ...overrides,
    ],
  },
  { name: 'reinstall', command: () => ['install'] },
  { name: 'generate', command: () => ['run', 'generate'] },
  {
    name: 'cache-sync',
    env: UNQUEUED,
    command: () => ['run', 'cache:sync'],
  },
  {
    name: 'format',
    command: (run) => workspaceTool(run, 'reorg/format.ts'),
  },
  {
    name: 'completeness',
    command: (run) =>
      workspaceTool(
        run,
        'reorg/completeness-check.ts',
        '--base',
        'HEAD',
        ...run.registry
      ),
  },
  {
    name: 'lint-naming',
    env: UNQUEUED,
    command: () => ['run', 'lint:naming'],
  },
  {
    name: 'lint-root',
    env: PULL_REQUEST_STAGE,
    command: () => ['run', 'lint:root'],
  },
  {
    name: 'types',
    env: UNQUEUED,
    command: (run) => workspaceTool(run, 'scripts/type-batch.ts', '--all'),
  },
  {
    name: 'types-rest',
    env: UNQUEUED,
    command: (run) => workspaceTool(run, 'reorg/types-rest.ts'),
  },
];

function stepEnvironment(run: Run, step: Step): NodeJS.ProcessEnv {
  const inherited = Object.entries(process.env).filter(
    ([name]) => name !== 'CI' && !name.startsWith('GIT_')
  );
  return {
    ...Object.fromEntries(inherited),
    MISE_TRUSTED_CONFIG_PATHS: run.directory,
    ...step.env,
  };
}

function logFile(run: Run, step: Step): string {
  return join(run.logs, `${step.name}.log`);
}

function execute(run: Run, step: Step, output: number): boolean {
  const command = step.command(run);
  if (command === undefined) {
    writeSync(output, 'git tracks no reorg tools in the rehearsal\n');
    return false;
  }
  process.stdout.write(`[rehearse] ${step.name}: bun ${command.join(' ')}\n`);
  const { status, error } = spawnSync(process.execPath, [...command], {
    cwd: run.directory,
    env: stepEnvironment(run, step),
    stdio: ['ignore', output, output],
    timeout: STEP_TIMEOUT_MS,
  });
  if (error) writeSync(output, `${error.message}\n`);
  return status === 0;
}

function runStep(run: Run, step: Step): Outcome {
  const log = logFile(run, step);
  const started = performance.now();
  const output = openSync(log, 'w');
  const result = execute(run, step, output) ? 'PASS' : 'FAIL';
  closeSync(output);
  const seconds = Math.round((performance.now() - started) / 1000);
  process.stdout.write(`[rehearse] ${result} ${step.name}\n`);
  return { step: step.name, result, seconds, log };
}

function runSteps(run: Run, steps: readonly Step[]): readonly Outcome[] {
  for (const step of steps) rmSync(logFile(run, step), { force: true });
  const outcomes: Outcome[] = [];
  let stopped = false;
  for (const step of steps) {
    const outcome: Outcome = stopped
      ? { step: step.name, result: 'NOT RUN', seconds: 0, log: '-' }
      : runStep(run, step);
    outcomes.push(outcome);
    stopped ||= step.stopsRun === true && outcome.result === 'FAIL';
  }
  return outcomes;
}

function formatTable(outcomes: readonly Outcome[]): string {
  const rows = [
    ['step', 'result', 'seconds', 'log'],
    ['---', '---', '---', '---'],
    ...outcomes.map(({ step, result, seconds, log }) => [
      step,
      result,
      String(seconds),
      log,
    ]),
  ];
  return rows.map((row) => `| ${row.join(' | ')} |\n`).join('');
}

function options() {
  return parseArgs({
    args: process.argv.slice(2),
    options: {
      dir: { type: 'string' },
      keep: { type: 'boolean' },
      only: { type: 'string' },
      registry: { type: 'string' },
      'text-edits': { type: 'string' },
    },
    strict: true,
  }).values;
}

function main(): void {
  const flags = options();
  const root = repositoryRoot(process.cwd());
  const steps = STEPS.filter(
    ({ name }) => flags.only === undefined || name === flags.only
  );
  if (steps.length === 0)
    throw new Error(
      `Unknown step ${flags.only ?? ''}; choose ${STEPS.map(({ name }) => name).join(', ')}`
    );
  const directory = resolveScratch(
    root,
    flags.dir ? resolve(flags.dir) : join(dirname(root), 'reorg-rehearsal')
  );
  const registry = flags.registry
    ? ['--registry', resolve(flags.registry)]
    : [];
  const textEdits = flags['text-edits']
    ? ['--text-edits', resolve(flags['text-edits'])]
    : [];
  const run: Run = {
    directory,
    logs: `${directory}-logs`,
    registry,
    overrides: [...registry, ...textEdits],
  };
  if (flags.only === undefined) resetRehearsal(root, directory);
  else openRehearsal(directory);
  mkdirSync(run.logs, { recursive: true });
  const outcomes = runSteps(run, steps);
  if (flags.only === undefined && !flags.keep) removeRehearsal(root, directory);
  else process.stdout.write(`[rehearse] kept ${directory}\n`);
  process.stdout.write(formatTable(outcomes));
  if (outcomes.some(({ result }) => result !== 'PASS')) process.exitCode = 1;
}

main();
