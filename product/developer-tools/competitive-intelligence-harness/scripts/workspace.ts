// @io-wall-ok filesystem process
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { RepositoryFacts } from '@product/competitive-intelligence-shared/knowledge-checks';
import type { Evidence } from '@product/competitive-intelligence-shared/knowledge-model';
import { sha256Of } from '../src/image-fingerprint';
import { filesIn, writeAtomically } from '../src/repository-files';

export const REPO = join(import.meta.dirname, '../../../..');
export const KNOWLEDGE = join(import.meta.dirname, '../knowledge');
export const CACHE = join(import.meta.dirname, '../.cache');
const IMAGES = 'docs/competitive-intelligence/images';

export function repositoryFacts(): RepositoryFacts {
  return {
    exists: (path) => existsSync(join(REPO, path)),
    digest: (path) => sha256Of(readFileSync(join(REPO, path))),
    imageFiles: filesIn(join(REPO, IMAGES)).map((file) => ({
      path: `${IMAGES}/${file.path}`,
      bytes: file.bytes,
    })),
    knowledgeBytes: filesIn(KNOWLEDGE).reduce(
      (sum, file) => sum + file.bytes,
      0
    ),
  };
}

export function changedSince(revision: string): ReadonlySet<string> {
  const { exitCode, stdout } = Bun.spawnSync(
    ['git', 'diff', '--name-only', revision],
    { cwd: REPO, stderr: 'ignore' }
  );
  return new Set(exitCode === 0 ? stdout.toString().trim().split('\n') : []);
}

export function copyIntoRepository(from: string, to: string): void {
  writeAtomically(join(REPO, to), readFileSync(from));
}

export function storeImage(path: string, bytes: Uint8Array): void {
  writeAtomically(join(REPO, path), bytes);
}

export function pruneImages(
  owner: string,
  evidence: readonly Evidence[]
): void {
  const used = new Set(
    evidence.flatMap((entry) =>
      entry.image === null ? [] : [entry.image.path]
    )
  );
  const owned = new RegExp(`^${owner}-[0-9a-f]{16}\\.(?:webp|mp4)$`);
  for (const file of filesIn(join(REPO, IMAGES))) {
    const path = `${IMAGES}/${file.path}`;
    if (owned.test(file.path) && !used.has(path)) rmSync(join(REPO, path));
  }
}
