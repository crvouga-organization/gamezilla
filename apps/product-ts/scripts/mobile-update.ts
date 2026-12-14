// @io-wall-ok filesystem environment
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { version } from '@apps/product-client-ts/package.json';
import { webOrigin } from '@libs/product-identity-shared-ts/brand-hosts';
import { runAsync, runCapture } from '@libs/secrets-server-ts/subprocess';
import { renameReplacing } from '@pkgs/fs-server-ts/rename-replacing';
import { assertDistBuiltFor } from './dist-commit';

export async function packageMobileUpdate(
  bundle: string,
  dist: string,
  commit: string
) {
  assertDistBuiltFor(bundle, commit);
  const directory = join(dist, 'mobile-update');
  mkdirSync(directory, { recursive: true });
  const archive = join(directory, 'bundle.zip');
  rmSync(archive, { force: true });
  await runAsync('zip', ['-q', '-X', '-r', archive, '.', '-x', '.vite/*'], {
    cwd: bundle,
  });
  const checksum = createHash('sha256')
    .update(readFileSync(archive))
    .digest('hex');
  const name = 'mobile-' + checksum + '.zip';
  renameReplacing(archive, join(dist, 'assets', name));
  writeFileSync(
    join(directory, version + '.json'),
    JSON.stringify({
      version: version + '+' + commit,
      url: webOrigin() + '/assets/' + name,
      checksum,
    })
  );
}

export async function buildMobileUpdate(
  productDir: string,
  commit: string,
  api: string
) {
  const cwd = join(productDir, '..', 'product-client-ts');
  await runAsync('bun', ['run', 'vite', 'build', '--mode', 'mobile'], {
    cwd,
    env: {
      ...process.env,
      VITE_API_URL: api,
      VITE_COMMIT_HASH: commit,
      VITE_COMMIT_DATE: runCapture(
        'git',
        ['show', '-s', '--format=%cI', commit],
        { cwd }
      ).trim(),
    },
  });
  await packageMobileUpdate(
    join(cwd, 'dist-mobile'),
    join(productDir, 'dist'),
    commit
  );
}
