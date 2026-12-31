import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import type { Gh } from '@platform/sql-cli-prod-shared/client';
import { readSealedResult } from './result-file-io';

async function deleteArtifact(
  gh: Gh,
  repo: string,
  runId: string,
  name: string
): Promise<void> {
  const id = await gh([
    'api',
    `repos/${repo}/actions/runs/${runId}/artifacts`,
    '--jq',
    `.artifacts[] | select(.name == "${name}") | .id`,
  ]);
  if (id !== '')
    await gh(['api', '-X', 'DELETE', `repos/${repo}/actions/artifacts/${id}`]);
}

export function artifactDownloader(gh: Gh, scratchRoot: string) {
  return async (repo: string, runId: string, name: string) => {
    const dir = join(scratchRoot, name);
    try {
      await gh([
        'run',
        'download',
        runId,
        '--repo',
        repo,
        '--name',
        name,
        '--dir',
        dir,
      ]);
      return await readSealedResult(dir);
    } finally {
      removeTree(dir, { whenLocked: 'leave' });
      await deleteArtifact(gh, repo, runId, name).catch(() => undefined);
    }
  };
}
