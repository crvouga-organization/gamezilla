#!/usr/bin/env bun
// @io-wall-ok clock environment filesystem process
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { argumentBatches } from '../scripts/argument-batches';
import { git, listFiles, repositoryRoot } from './repository';
import { repinReviewedFiles } from './reviewed-digests';

const FORMATTED = /\.(?:[cm]?[jt]sx?|jsonc?|css|grit)$/;
const MANIFEST = /(?:^|\/)package\.json$/;
const BATCH_CHARACTERS = 120_000;
const PARALLEL_BATCHES = 4;
const BATCH_TIMEOUT_MS = 5 * 60 * 1000;

function changedFiles(root: string): readonly string[] {
  const changed = git(
    root,
    'diff',
    '-z',
    '--name-only',
    '--no-renames',
    '--diff-filter=d',
    'HEAD'
  ).split('\0');
  const untracked = listFiles(root, '--others', '--exclude-standard');
  return [...new Set([...changed, ...untracked])].filter(
    (path) =>
      FORMATTED.test(path) &&
      lstatSync(join(root, path), { throwIfNoEntry: false })?.isFile() === true
  );
}

function withoutLint(biome: unknown): object {
  if (!biome || typeof biome !== 'object' || Array.isArray(biome))
    throw new Error('Expected a Biome configuration object');
  return { ...biome, plugins: [], linter: { enabled: false } };
}

async function runBatch(
  root: string,
  command: readonly string[],
  files: readonly string[]
): Promise<string | undefined> {
  const child = Bun.spawn([process.execPath, 'run', ...command, ...files], {
    cwd: root,
    env: { ...process.env, CI: 'true' },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: BATCH_TIMEOUT_MS,
  });
  const [stdout, stderr] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  const code = await child.exited;
  if (code === 0) return undefined;
  const reason =
    child.signalCode === null ? `exit ${String(code)}` : child.signalCode;
  return `${command[0] ?? ''} failed (${reason}) on ${String(files.length)} files from ${files[0] ?? ''}\n${stdout}${stderr}`;
}

async function runBatches(
  root: string,
  command: readonly string[],
  files: readonly string[]
): Promise<readonly string[]> {
  const batches = argumentBatches(files, BATCH_CHARACTERS);
  const lanes = Array.from({ length: PARALLEL_BATCHES }, async (_, lane) => {
    const failures: (string | undefined)[] = [];
    for (const [index, batch] of batches.entries()) {
      if (index % PARALLEL_BATCHES === lane)
        failures.push(await runBatch(root, command, batch));
    }
    return failures;
  });
  return (await Promise.all(lanes))
    .flat()
    .filter((failure) => failure !== undefined);
}

export async function formatChanged(root: string): Promise<boolean> {
  const started = performance.now();
  const files = changedFiles(root);
  const cache = join(root, '.cache');
  mkdirSync(cache, { recursive: true });
  const configPath = join(cache, `biome-scope.reorg-${process.pid}.json`);
  writeFileSync(
    configPath,
    JSON.stringify(
      withoutLint(JSON.parse(readFileSync(join(root, 'biome.json'), 'utf8')))
    )
  );
  const failures: string[] = [];
  try {
    const manifests = files.filter((path) => MANIFEST.test(path));
    failures.push(
      ...(await runBatches(root, ['sort-package-json'], manifests))
    );
    const biome = [
      'biome',
      'check',
      '--write',
      '--no-errors-on-unmatched',
      `--config-path=${configPath}`,
    ];
    failures.push(...(await runBatches(root, biome, files)));
  } finally {
    rmSync(configPath, { force: true });
  }
  if (failures.length === 0) failures.push(...repinReviewedFiles(root));
  for (const failure of failures) process.stderr.write(`[reorg] ${failure}\n`);
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  process.stdout.write(
    `[reorg] formatted ${String(files.length)} files in ${seconds} s, ${String(failures.length)} failed batches\n`
  );
  return failures.length === 0;
}

if (import.meta.main && !(await formatChanged(repositoryRoot(process.cwd()))))
  process.exitCode = 1;
