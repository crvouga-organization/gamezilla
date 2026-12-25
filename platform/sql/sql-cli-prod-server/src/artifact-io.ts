import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { createNodeFsObjectStore } from '@platform/object-store-node-fs-server/impl-node-fs';
import { wallNodeFs } from '@platform/object-store-node-fs-server/wall-node-fs';
import { readUtf8 } from '@platform/object-store-shared/helpers';
import type { Gh } from '@platform/sql-cli-prod-shared/client';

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

async function readOnlyFile(dir: string): Promise<string> {
  const store = createNodeFsObjectStore({
    rootDir: dir,
    fs: wallNodeFs(),
    layout: 'tree',
  });
  const [key] = await store.listKeys();
  const text = key === undefined ? null : await readUtf8(store, key);
  if (text === null) throw new Error('The run produced no result.');
  return text;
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
      return await readOnlyFile(dir);
    } finally {
      removeTree(dir, { whenLocked: 'leave' });
      await deleteArtifact(gh, repo, runId, name).catch(() => undefined);
    }
  };
}
