// @io-wall-ok process
import { join } from 'node:path';
import { REPOSITORY } from '@libs/scenario-catalog-harness-ts/catalog-files';

export function formatFiles(paths: readonly string[]): void {
  if (paths.length === 0) return;
  const { exitCode, stderr } = Bun.spawnSync(
    [
      join(REPOSITORY, 'node_modules/.bin/biome'),
      'format',
      '--write',
      ...paths,
    ],
    { cwd: REPOSITORY, stdout: 'ignore', stderr: 'pipe' }
  );
  if (exitCode !== 0)
    throw new Error(`formatting failed: ${stderr.toString()}`);
}
