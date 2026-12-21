// @io-wall-ok filesystem environment process
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { version } from '@apps/product-client-ts/package.json';
import { webOrigin } from '@libs/product-identity-shared-ts/brand-hosts';
import { runAsync, runCapture } from '@libs/secrets-server-ts/subprocess';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { renameReplacing } from '@pkgs/fs-server-ts/rename-replacing';
import {
  artifactDigest,
  artifactManifest,
} from '@pkgs/vite-workspace-resolver-server-ts/artifact-protection';
import { assertDistBuiltFor } from './dist-commit';

function stageArchive(bundle: string, commit: string, stage: string) {
  const files = assertDistBuiltFor(bundle, commit).filter(
    (file) => !file.path.startsWith('.vite/')
  );
  const names = files
    .map((file) => file.path)
    .concat('artifact-provenance.json')
    .sort();
  for (const name of names) {
    const path = join(stage, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(
      path,
      name === 'artifact-provenance.json'
        ? artifactManifest(files, commit, 'build')
        : readFileSync(join(bundle, name))
    );
    chmodSync(path, 0o644);
    utimesSync(path, 946684800, 946684800);
  }
  assertDistBuiltFor(stage, commit);
  return names;
}

function zipBundle(bundle: string, commit: string, archive: string) {
  const stage = mkdtempSync(join(tmpdir(), 'mobile-update-'));
  try {
    const files = stageArchive(bundle, commit, stage);
    execFileSync('zip', ['-q', '-X', resolve(archive), '-@'], {
      cwd: stage,
      input: files.join('\n') + '\n',
      env: { PATH: process.env['PATH'], TZ: 'UTC' },
    });
  } finally {
    removeTree(stage);
  }
}

export async function packageMobileUpdate(
  bundle: string,
  dist: string,
  commit: string
) {
  const directory = join(dist, 'mobile-update');
  mkdirSync(directory, { recursive: true });
  const archive = join(directory, 'bundle.zip');
  rmSync(archive, { force: true });
  zipBundle(bundle, commit, archive);
  const checksum = createHash('sha256')
    .update(readFileSync(archive))
    .digest('hex');
  const name = 'mobile-' + checksum + '.zip';
  renameReplacing(archive, join(dist, 'assets', name));
  const description = JSON.stringify({
    version: version + '+' + commit,
    url: webOrigin() + '/assets/' + name,
    checksum,
  });
  const descriptor = 'mobile-update/' + version + '.json';
  writeFileSync(join(dist, descriptor), description);
  return {
    commit,
    archive: { path: 'assets/' + name, sha256: checksum },
    descriptor: { path: descriptor, sha256: artifactDigest(description) },
  };
}

export async function buildMobileBundle(
  productDir: string,
  commit: string,
  api: string
): Promise<string> {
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
  return join(cwd, 'dist-mobile');
}

export async function buildMobileUpdate(
  productDir: string,
  commit: string,
  api: string
) {
  const bundle = await buildMobileBundle(productDir, commit, api);
  return packageMobileUpdate(bundle, join(productDir, 'dist'), commit);
}
