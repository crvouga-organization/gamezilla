// @io-wall-ok filesystem
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';

import { tryHoldFileLock } from '../src/stack-lock';

type Scope = {
  readonly part: { readonly index: number } | undefined;
  readonly testPaths: readonly string[];
  readonly specPaths: readonly string[];
  readonly tags: string | undefined;
  readonly bunArgs: readonly string[];
};

function focused(cli: Scope) {
  return (
    cli.testPaths.length > 0 ||
    cli.specPaths.length > 0 ||
    cli.tags !== undefined ||
    cli.bunArgs.length > 0
  );
}

function reserveReport(path: string): () => void {
  const release = tryHoldFileLock(path);
  if (release === null) {
    throw new Error(`Cannot reserve spec output. Another suite holds ${path}`);
  }
  return release;
}

export function specWorkspace(root: string, cli: Scope) {
  const bucket =
    cli.part === undefined ? 'all' : 'part-' + String(cli.part.index);
  const cache = join(root, '.cache');
  const scratch = join(cache, 'spec-runs');
  mkdirSync(scratch, { recursive: true });
  const ownsReport = !focused(cli);
  const release = ownsReport
    ? reserveReport(join(scratch, bucket + '.lock'))
    : undefined;
  try {
    const work = mkdtempSync(join(scratch, bucket + '-'));
    const stubs = join(work, 'spec');
    const report = ownsReport
      ? join(cache, 'harness-report', bucket)
      : join(work, 'report');
    if (ownsReport) removeTree(report);
    mkdirSync(report, { recursive: true });
    let closed = false;
    return {
      bucket,
      stubs,
      report,
      ownsReport,
      close() {
        if (closed) return;
        closed = true;
        try {
          removeTree(ownsReport ? work : stubs);
        } finally {
          release?.();
        }
      },
    };
  } catch (error) {
    release?.();
    throw error;
  }
}
