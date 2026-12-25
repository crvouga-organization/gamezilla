// @io-wall-ok filesystem environment
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  governanceInvariantViolations,
  isWatchedGovernanceFile,
  reviewedFiles,
} from '@platform/workspace-cli-harness/governance-violations';
import {
  agentScopeViolations,
  parseLabelList,
} from '@platform/workspace-cli-harness/verify-agent-pr-scope';

function governanceTexts(
  paths: Iterable<string>,
  root: string
): Readonly<Record<string, string | null>> {
  const texts: Record<string, string | null> = {};
  for (const path of paths) {
    const absolute = join(root, path);
    texts[path] = lstatSync(absolute, { throwIfNoEntry: false })?.isFile()
      ? readFileSync(absolute, 'utf8')
      : null;
  }
  return texts;
}

export function reviewedPolicyErrors(root: string): readonly string[] {
  return governanceInvariantViolations(
    governanceTexts(reviewedFiles.keys(), root)
  );
}

export function governanceErrors(
  changedPaths: readonly string[],
  renames: ReadonlyMap<string, string>,
  root: string
): readonly string[] {
  return agentScopeViolations({
    actor: process.env['PR_AUTHOR'] ?? '',
    labels: parseLabelList(process.env['PR_LABELS']),
    changedPaths,
    renames,
    files: governanceTexts(changedPaths.filter(isWatchedGovernanceFile), root),
  });
}
