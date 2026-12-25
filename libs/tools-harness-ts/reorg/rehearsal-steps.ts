// @io-wall-ok environment filesystem process
import { spawnSync } from 'node:child_process';
import { writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { listFiles } from './repository';

const STEP_TIMEOUT_MS = 45 * 60 * 1000;
const UNQUEUED = { CI: 'true' };
const PULL_REQUEST_STAGE = { ...UNQUEUED, VERIFY_CI_STAGE: 'pr' };

export interface Step {
  readonly name: string;
  readonly command: (run: Run) => readonly string[] | undefined;
  readonly env?: Readonly<Record<string, string>>;
  readonly stopsRun?: boolean;
}

export interface Run {
  readonly directory: string;
  readonly overrides: readonly string[];
  readonly registry: readonly string[];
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

export const TREE_STEPS: readonly Step[] = [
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
];

export const GATE_STEPS: readonly Step[] = [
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

function writeError(output: number | 'inherit', message: string): void {
  if (output === 'inherit') process.stderr.write(message);
  else writeSync(output, message);
}

export function execute(
  run: Run,
  step: Step,
  output: number | 'inherit',
  label: string
): boolean {
  const command = step.command(run);
  if (command === undefined) {
    writeError(output, 'git tracks no reorg tools in the rehearsal\n');
    return false;
  }
  process.stdout.write(`[${label}] ${step.name}: bun ${command.join(' ')}\n`);
  const { status, error } = spawnSync(process.execPath, [...command], {
    cwd: run.directory,
    env: stepEnvironment(run, step),
    stdio: ['ignore', output, output],
    timeout: STEP_TIMEOUT_MS,
  });
  if (error) writeError(output, `${error.message}\n`);
  return status === 0;
}
