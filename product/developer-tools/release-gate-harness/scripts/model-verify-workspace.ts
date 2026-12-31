// @io-wall-ok filesystem
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { removeSpecEvidence } from '@platform/conformance-server/evidence-store';
import { removeTree } from '@platform/fs-server/remove-tree';
import { copyModelEvidence } from '@platform/workspace-cli-harness/verify-model-evidence';

function removeModelEvidence(report: string, specUri: string): void {
  const out = specUri.replace(/\W+/g, '-');
  for (const checker of ['apalache', 'tlc'])
    removeTree(join(report, checker, out));
  removeSpecEvidence(report, specUri);
}

export async function withModelWorkspace<T>(
  packageDir: string,
  verify: (workspace: string) => Promise<T>,
  only: readonly string[],
  mergeEvidence = false
): Promise<T> {
  const cache = join(packageDir, '.cache');
  mkdirSync(cache, { recursive: true });
  const workspace = mkdtempSync(join(cache, 'model-verify-'));
  const report = join(cache, 'harness-report/models');
  try {
    return await verify(workspace);
  } finally {
    try {
      settleModelEvidence(workspace, report, only, mergeEvidence);
    } finally {
      removeTree(workspace, { whenLocked: 'leave' });
    }
  }
}

function settleModelEvidence(
  workspace: string,
  report: string,
  only: readonly string[],
  mergeEvidence: boolean
): void {
  if (!mergeEvidence) removeEvidenceFor(report, only);
  copyModelEvidence(workspace, report);
}

function removeEvidenceFor(report: string, only: readonly string[]): void {
  for (const specUri of only) removeModelEvidence(report, specUri);
}
