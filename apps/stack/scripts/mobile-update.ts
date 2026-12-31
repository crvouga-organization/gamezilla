// @io-wall-ok filesystem environment process
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { installedLane } from '@apps/client/native-lane';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceByName,
} from '@platform/fs-server/workspaces';
import {
  artifactManifest,
  materializedFiles,
} from '@product/app-shell-vite-server/artifact-protection';
import { runAsync, runCapture } from '@product/infra-secrets-server/subprocess';

export type PreparedMobileUpdate = {
  readonly lane: string;
  readonly commit: string;
  readonly checksum: string;
  readonly bytes: Buffer;
};

function stageArchive(bundle: string, commit: string, stage: string) {
  const files = materializedFiles(bundle).filter(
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
  const lane = installedLane();
  if (
    !readFileSync(join(bundle, 'index.html'), 'utf8').endsWith(
      mobileStamp(commit, lane)
    )
  )
    throw new Error('Mobile build belongs to another commit or native lane');
  const outDir = mkdtempSync(join(tmpdir(), 'mobile-update-archive-'));
  try {
    const archive = join(outDir, 'bundle.zip');
    await zipBundle(bundle, commit, archive);
    const bytes = readFileSync(archive);
    const checksum = createHash('sha256').update(bytes).digest('hex');
    return { lane, commit, checksum, bytes };
  } finally {
    removeTree(outDir);
  }
}

export async function buildMobileBundle(
  productDir: string,
  commit: string,
  api: string,
  extraEnv: Readonly<Record<string, string | undefined>> = {}
): Promise<string> {
  const cwd = workspaceByName(
    readWorkspaces(findWorkspaceRoot(productDir)),
    '@apps/client'
  ).directory;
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
  const bundle = join(cwd, 'dist-mobile');
  appendFileSync(
    join(bundle, 'index.html'),
    mobileStamp(commit, installedLane())
  );
  return bundle;
}

export function mobileStamp(commit: string, lane: string) {
  return '\n<!-- mobile:' + lane + '+' + commit + ' -->\n';
}
