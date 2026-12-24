#!/usr/bin/env bun
// @io-wall-ok filesystem process
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import {
  jsonField,
  jsonString,
  jsonStringArray,
  requiredString,
} from '../scripts/json-fields';
import { sharesTypeOptions } from '../scripts/type-batch-plan';
import { listFiles, repositoryRoot } from './repository';

const CONCURRENCY = 6;

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function typedWorkspaces(): readonly string[] {
  const globs = jsonStringArray(
    jsonField(readJson('package.json'), 'workspaces')
  );
  if (globs === undefined) throw new Error('The root lists no workspaces');
  return listFiles(
    '.',
    '--',
    ...globs.map((glob) => `:(glob)${glob}/package.json`)
  )
    .filter((path) => {
      const scripts = jsonField(readJson(path), 'scripts');
      return jsonString(jsonField(scripts, 'tc')) !== undefined;
    })
    .map((path) => posix.dirname(path));
}

function main(): void {
  process.chdir(repositoryRoot(process.cwd()));
  const inBatch = sharesTypeOptions(process.cwd());
  const workspaces = typedWorkspaces();
  const rest = workspaces.filter((directory) => !inBatch(directory));
  process.stdout.write(
    `${String(workspaces.length)} typed workspaces: ${String(workspaces.length - rest.length)} in the type batch, ${String(rest.length)} checked here\n`
  );
  if (rest.length === 0) return;
  const filters = rest.map(
    (directory) =>
      `--filter=${requiredString(readJson(`${directory}/package.json`), 'name')}`
  );
  const { status } = spawnSync(
    process.execPath,
    [
      'run',
      'turbo',
      'run',
      'tc',
      '--continue',
      '--output-logs=errors-only',
      `--concurrency=${String(CONCURRENCY)}`,
      ...filters,
    ],
    { stdio: 'inherit' }
  );
  process.exitCode = status ?? 1;
}

main();
