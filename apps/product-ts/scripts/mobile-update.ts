// @io-wall-ok filesystem environment process
import { createHash } from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { version } from '@apps/product-client-ts/package.json';
import { webOrigin } from '@libs/product-identity-shared-ts/brand-hosts';
import { runAsync, runCapture } from '@libs/secrets-server-ts/subprocess';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import {
  artifactDigest,
  artifactManifest,
} from '@pkgs/vite-workspace-resolver-server-ts/artifact-protection';
import { assertDistBuiltFor } from './dist-commit';

export type PreparedMobileUpdate = {
  readonly commit: string;
  readonly checksum: string;
  readonly bytes: Buffer;
};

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

async function zipBundle(bundle: string, commit: string, archive: string) {
  const stage = mkdtempSync(join(tmpdir(), 'mobile-update-'));
  try {
    const files = stageArchive(bundle, commit, stage);
    const proc = Bun.spawn(['zip', '-q', '-X', resolve(archive), '-@'], {
      cwd: stage,
      stdin: new TextEncoder().encode(files.join('\n') + '\n'),
      stdout: 'ignore',
      stderr: 'pipe',
      env: { PATH: process.env['PATH'], TZ: 'UTC' },
    });
    const [stderr, exitCode] = await Promise.all([
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (exitCode !== 0) {
      throw new Error(`zip exited ${String(exitCode)}: ${stderr.trim()}`);
    }
  } finally {
    removeTree(stage);
  }
}

export async function prepareMobileUpdate(
  bundle: string,
  commit: string
): Promise<PreparedMobileUpdate> {
  const outDir = mkdtempSync(join(tmpdir(), 'mobile-update-archive-'));
  try {
    const archive = join(outDir, 'bundle.zip');
    await zipBundle(bundle, commit, archive);
    const bytes = readFileSync(archive);
    const checksum = createHash('sha256').update(bytes).digest('hex');
    return { commit, checksum, bytes };
  } finally {
    removeTree(outDir);
  }
}

export function installMobileUpdate(
  prepared: PreparedMobileUpdate,
  dist: string
) {
  mkdirSync(join(dist, 'assets'), { recursive: true });
  mkdirSync(join(dist, 'mobile-update'), { recursive: true });
  const name = 'mobile-' + prepared.checksum + '.zip';
  writeFileSync(join(dist, 'assets', name), prepared.bytes);
  const description = JSON.stringify({
    version: version + '+' + prepared.commit,
    url: webOrigin() + '/assets/' + name,
    checksum: prepared.checksum,
  });
  const descriptor = 'mobile-update/' + version + '.json';
  writeFileSync(join(dist, descriptor), description);
  return {
    commit: prepared.commit,
    archive: { path: 'assets/' + name, sha256: prepared.checksum },
    descriptor: { path: descriptor, sha256: artifactDigest(description) },
  };
}

export async function packageMobileUpdate(
  bundle: string,
  dist: string,
  commit: string
) {
  return installMobileUpdate(await prepareMobileUpdate(bundle, commit), dist);
}

export async function buildMobileBundle(
  productDir: string,
  commit: string,
  api: string,
  extraEnv: Readonly<Record<string, string | undefined>> = {}
): Promise<string> {
  const cwd = join(productDir, '..', 'product-client-ts');
  await runAsync('bun', ['run', 'vite', 'build', '--mode', 'mobile'], {
    cwd,
    env: {
      ...process.env,
      ...extraEnv,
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
