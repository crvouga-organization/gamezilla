// @io-wall-ok filesystem process
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isProdSrcPath } from './dbc-ast-helpers';
import {
  detectContractRegressions,
  hasSpecAndVerificationEvidence,
} from './dbc-regression';

function readGitFile(
  root: string,
  rev: string,
  path: string
): string | undefined {
  const res = spawnSync('git', ['show', `${rev}:${path}`], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  return res.status === 0 ? res.stdout : undefined;
}

function readAfterFile(
  root: string,
  head: string | undefined,
  path: string
): string | undefined {
  if (head !== undefined && head.length > 0) {
    return readGitFile(root, head, path);
  }
  const full = join(root, path);
  return existsSync(full) ? readFileSync(full, 'utf8') : undefined;
}

export function dbcChangedRegressionErrors(input: {
  readonly root: string;
  readonly base: string | undefined;
  readonly head: string | undefined;
  readonly changedPaths: readonly string[];
}): readonly string[] {
  if (hasSpecAndVerificationEvidence(input.changedPaths)) return [];
  const baseRev = input.base || 'HEAD';
  const errors: string[] = [];
  for (const path of input.changedPaths) {
    if (
      !isProdSrcPath(path) ||
      path.startsWith('pkgs/assert-root-shared-ts/')
    ) {
      continue;
    }
    const beforeText = readGitFile(input.root, baseRev, path);
    const afterText =
      beforeText === undefined
        ? undefined
        : readAfterFile(input.root, input.head, path);
    if (beforeText === undefined || afterText === undefined) continue;
    for (const finding of detectContractRegressions({
      path,
      beforeText,
      afterText,
      changedPaths: input.changedPaths,
    })) {
      errors.push(
        `DBC-11-CONTRACT-REGRESSION ${finding.path}: ${finding.message} (preserve/strengthen the contract or update both specs/** and tests/mutants)`
      );
    }
  }
  return errors;
}
