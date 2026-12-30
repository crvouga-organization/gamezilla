#!/usr/bin/env bun
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
// @io-wall-ok filesystem process
import {
  findWorkspaceRoot,
  readWorkspaces,
} from '@platform/fs-server/workspaces';
import { evaluatePackageSrp } from '../src/evaluate';
import type { SrpManifest, SrpSourceFile } from '../src/rules';

const REPO_ROOT = findWorkspaceRoot(import.meta.dirname);

function listSourceFiles(
  pkg: string,
  files: readonly string[]
): SrpSourceFile[] {
  const prefix = pkg + '/';
  return files
    .filter((path) => path.startsWith(prefix) && /\.[cm]?[jt]sx?$/.test(path))
    .map((path) => ({
      path: path.slice(prefix.length),
      text: readFileSync(join(REPO_ROOT, path), 'utf8'),
    }));
}

function readManifest(path: string): SrpManifest {
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new TypeError('Invalid workspace manifest: ' + path);
  }
  return parsed;
}

function checkWorkspaces(): void {
  const files = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    }
  )
    .split('\0')
    .filter((path) => path.length > 0 && existsSync(join(REPO_ROOT, path)));
  let total = 0;
  let affected = 0;
  const workspaces = readWorkspaces(REPO_ROOT);
  if (!workspaces.length || !files.length) {
    throw new Error('No workspace inputs found');
  }
  for (const { path: pkg, directory } of workspaces) {
    const findings = evaluatePackageSrp({
      pkg,
      manifest: readManifest(join(directory, 'package.json')),
      modules: listSourceFiles(pkg, files),
    });
    if (!findings.length) continue;
    total += findings.length;
    affected++;
    console.error([pkg, ...findings.map((line) => '  ' + line)].join('\n'));
  }
  process.stdout.write(
    `${String(total)} responsibility violations across ${String(affected)} of ${String(workspaces.length)} workspaces\n`
  );
  if (total > 0) process.exitCode = 1;
}

if (import.meta.main) checkWorkspaces();
