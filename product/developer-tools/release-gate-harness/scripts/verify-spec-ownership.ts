#!/usr/bin/env bun
// @io-wall-ok process environment
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import {
  commitsInRange,
  mergeStagedViolations,
  ownershipViolations,
  stagedViolations,
} from '@platform/workspace-cli-harness/spec-ownership';

export {
  type Commit,
  isSpecFile,
  mergeStagedViolations,
  ownershipViolations,
  stagedViolations,
} from '@platform/workspace-cli-harness/spec-ownership';

const REPO_ROOT = join(import.meta.dirname, '../../../..');

function changedPaths(ref: string): readonly string[] {
  return git(['diff', '--cached', '--name-only', ref])
    .split('\n')
    .filter(Boolean);
}

function automaticMergeChanges(): readonly string[] | undefined {
  const result = spawnSync(
    'git',
    ['rev-parse', '--verify', '--quiet', 'AUTO_MERGE^{tree}'],
    { cwd: REPO_ROOT, encoding: 'utf8' }
  );
  if (result.status === 1) return undefined;
  if (result.status !== 0)
    throw new Error(`Cannot read automatic merge: ${result.stderr}`);
  return changedPaths(result.stdout.trim());
}

function verifyStagedOwnership(): readonly string[] {
  const staged = git(['diff', '--cached', '--name-only'])
    .split('\n')
    .filter(Boolean);
  const merge = spawnSync(
    'git',
    ['rev-parse', '--verify', '--quiet', 'MERGE_HEAD'],
    { cwd: REPO_ROOT, encoding: 'utf8' }
  );
  if (merge.status === 1) return stagedViolations(staged);
  if (merge.status !== 0)
    throw new Error(`Cannot read merge parent: ${merge.stderr}`);
  return mergeStagedViolations(
    staged,
    changedPaths(merge.stdout.trim()),
    automaticMergeChanges()
  );
}

function git(args: readonly string[]): string {
  const result = spawnSync('git', [...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }
  return result.stdout;
}

function resolveRange(): string {
  const base = process.env['PR_BASE'];
  const head = process.env['PR_HEAD'];
  if (
    base !== undefined &&
    base.length > 0 &&
    head !== undefined &&
    head.length > 0
  ) {
    return `${base}..${head}`;
  }
  return 'origin/main..HEAD';
}

if (import.meta.main) {
  const violations = process.argv.includes('--staged')
    ? verifyStagedOwnership()
    : ownershipViolations(commitsInRange(REPO_ROOT, resolveRange()));
  if (violations.length > 0) {
    console.error('spec ownership verification failed:');
    for (const v of violations) console.error(`  ${v}`);
    process.exit(1);
  }
  process.stdout.write('ok: specs change only in spec commits\n');
}
