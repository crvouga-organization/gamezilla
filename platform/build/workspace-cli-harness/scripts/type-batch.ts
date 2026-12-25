// @io-wall-ok environment filesystem process
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { runLocalCommand } from './local-verify-command';
import { localPrChanges, packageDirectories } from './pr-selection';
import { secretsScanRange } from './secrets-scan-range';
import {
  editedPackages,
  readTypeBatch,
  sharesTypeOptions,
  type TypeBatch,
} from './type-batch-plan';
import { type TypeProgram, typePrograms } from './type-batch-programs';

const ROOT = join(import.meta.dirname, '../../../..');
const COMPILER = join(ROOT, 'node_modules/.bin/tsc');
const EVERY_PACKAGE = '--all';
const MAX_THREADS = 8;

export async function checkTypeProgram(
  program: TypeProgram,
  directory: string,
  options: { readonly root: string; readonly keepState: boolean }
): Promise<boolean> {
  const { root, keepState } = options;
  mkdirSync(directory, { recursive: true });
  const config = join(directory, 'tsconfig.json');
  writeFileSync(
    config,
    JSON.stringify({
      extends: join(root, 'tsconfig.base.json'),
      files: program.files.map((file) => join(root, file)),
    })
  );
  const state = join(directory, 'tc.tsbuildinfo');
  const flags = keepState ? ['--incremental', '--tsBuildInfoFile', state] : [];
  const compiler = Bun.spawn([COMPILER, '--noEmit', ...flags, '-p', config], {
    cwd: root,
    env: {
      ...process.env,
      GOMAXPROCS: process.env['TURBO_LOCAL_VERIFY_PID']
        ? process.env['GOMAXPROCS']
        : String(Math.min(MAX_THREADS, availableParallelism())),
    },
    stdout: 'inherit',
    stderr: 'inherit',
  });
  return (await compiler.exited) === 0;
}

function workspaceBatch(): TypeBatch {
  const packages = [...packageDirectories(ROOT)].filter(sharesTypeOptions());
  const changes = localPrChanges(secretsScanRange(process.env), ROOT);
  return { packages: packages.sort(), edited: editedPackages(changes) };
}

async function main(): Promise<void> {
  const everyPackage = process.argv.includes(EVERY_PACKAGE);
  const { packages, edited } = everyPackage
    ? workspaceBatch()
    : readTypeBatch(process.env);
  let failures = 0;
  for (const [index, program] of typePrograms(
    packages,
    edited,
    ROOT
  ).entries()) {
    const directory = join(ROOT, '.cache/type-batch', String(index));
    const passed = await checkTypeProgram(program, directory, {
      root: ROOT,
      keepState: everyPackage,
    });
    process.stdout.write(
      `${passed ? 'Types agree' : 'Type errors'} across ${String(program.packages.length)} packages\n`
    );
    if (!passed) failures += 1;
  }
  if (failures === 0) return;
  process.stderr.write('Reproduce with: bun agent types\n');
  process.exitCode = 1;
}

if (import.meta.main) await runLocalCommand(main);
