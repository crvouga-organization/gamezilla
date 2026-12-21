// @io-wall-ok filesystem process
import { existsSync } from 'node:fs';
import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { sha256File } from './audio-process';
import type { SoundLockfile } from './lockfile';

const AUDIO_EXT_RE = /\.(mp3|wav|ogg|flac|m4a|opus)$/i;
const CACHE_OR_TEMP_RE = /(^|\/)(\.cache|cache|tmp|node_modules)(\/|$)/i;

async function listAudioFiles(
  rootDir: string,
  subDir: string
): Promise<readonly string[]> {
  const base = path.join(rootDir, subDir);
  if (!existsSync(base)) return [];
  const entries = await readdir(base, { recursive: true, encoding: 'utf8' });
  const files: string[] = [];
  for (const rel of entries) {
    const normalized = `${subDir}/${rel.replace(/\\/g, '/')}`;
    if (!AUDIO_EXT_RE.test(normalized)) continue;
    const info = await stat(path.join(rootDir, normalized));
    if (info.isFile()) files.push(normalized);
  }
  return files.sort();
}

export function readOptionalText(filePath: string): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    if (!existsSync(filePath)) {
      resolve(null);
      return;
    }
    resolve(readFile(filePath, 'utf8'));
  });
}

export async function writeIfChanged(
  filePath: string,
  content: string
): Promise<boolean> {
  const existing = await readOptionalText(filePath);
  if (existing === content) return false;
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  await writeFile(tmpPath, content, 'utf8');
  await rename(tmpPath, filePath);
  return true;
}

export async function writeBytesAtomic(
  filePath: string,
  bytes: Uint8Array
): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  await writeFile(tmpPath, bytes);
  await rename(tmpPath, filePath);
}

export async function verifyFileHash(
  rootDir: string,
  relPath: string,
  expectedSha256: string
): Promise<'ok' | 'missing' | 'mismatch'> {
  const full = path.join(rootDir, relPath);
  if (!existsSync(full)) return 'missing';
  const actual = await sha256File(full);
  return actual === expectedSha256 ? 'ok' : 'mismatch';
}

export async function collectOrphanAudioFiles(
  rootDir: string,
  lockfile: SoundLockfile
): Promise<readonly string[]> {
  const referenced = new Set<string>();
  for (const family of Object.values(lockfile.sounds)) {
    for (const slot of family.slots) {
      referenced.add(slot.sourcePath);
      referenced.add(slot.finalPath);
    }
  }
  const [assets, sources] = await Promise.all([
    listAudioFiles(rootDir, 'assets'),
    listAudioFiles(rootDir, 'sources'),
  ]);
  return [...assets, ...sources].filter((file) => !referenced.has(file)).sort();
}

export async function measureCommittedBytes(
  rootDir: string,
  lockfile: SoundLockfile
): Promise<{
  readonly committedBytes: number;
  readonly shippingBytes: number;
}> {
  const committedSet = new Set<string>();
  const shippingSet = new Set<string>();
  for (const family of Object.values(lockfile.sounds)) {
    for (const slot of family.slots) {
      committedSet.add(slot.sourcePath);
      committedSet.add(slot.finalPath);
      shippingSet.add(slot.finalPath);
    }
  }
  let committedBytes = 0;
  let shippingBytes = 0;
  for (const rel of committedSet) {
    const full = path.join(rootDir, rel);
    if (!existsSync(full)) continue;
    const info = await stat(full);
    committedBytes += info.size;
    if (shippingSet.has(rel)) shippingBytes += info.size;
  }
  return { committedBytes, shippingBytes };
}

export async function removeIfExists(filePath: string): Promise<void> {
  if (existsSync(filePath)) await rm(filePath, { force: true });
}

export async function promoteStagedFile(
  stagedPath: string,
  targetPath: string
): Promise<void> {
  await mkdir(path.dirname(targetPath), { recursive: true });
  await rename(stagedPath, targetPath);
}

function collectRequiredAssetPaths(lockfile: SoundLockfile): readonly string[] {
  const paths = new Set<string>();
  for (const family of Object.values(lockfile.sounds)) {
    for (const slot of family.slots) {
      paths.add(slot.sourcePath);
      paths.add(slot.finalPath);
      paths.add(slot.licenseEvidence);
    }
  }
  return [...paths].sort();
}

function queryGitTracked(
  rootDir: string,
  relPaths: readonly string[]
): ReadonlySet<string> | null {
  const probe = Bun.spawnSync(
    ['git', '-C', rootDir, 'rev-parse', '--is-inside-work-tree'],
    { stdout: 'pipe', stderr: 'pipe' }
  );
  if (probe.exitCode !== 0) return null;
  const listed = Bun.spawnSync(
    ['git', '-C', rootDir, 'ls-files', '--cached', '--', ...relPaths],
    { stdout: 'pipe', stderr: 'pipe' }
  );
  if (listed.exitCode !== 0) return null;
  const out = new TextDecoder().decode(listed.stdout);
  const tracked = new Set<string>();
  for (const line of out.split(/\r?\n/)) {
    const trimmed = line.trim().replace(/\\/g, '/');
    if (trimmed.length > 0) tracked.add(trimmed);
  }
  return tracked;
}

function partitionCheckablePaths(required: readonly string[]): {
  readonly problems: { readonly relPath: string; readonly reason: string }[];
  readonly checkable: readonly string[];
} {
  const problems: { readonly relPath: string; readonly reason: string }[] = [];
  const checkable: string[] = [];
  for (const rel of required) {
    const normalized = rel.replace(/\\/g, '/');
    const outside =
      path.isAbsolute(rel) ||
      normalized.split('/').includes('..') ||
      CACHE_OR_TEMP_RE.test(normalized);
    if (outside) {
      problems.push({
        relPath: normalized,
        reason: `Required asset "${normalized}" points to a cache or outside path instead of a tracked repository path.`,
      });
    } else {
      checkable.push(normalized);
    }
  }
  return { problems, checkable };
}

export function findUntrackedRequiredAssets(args: {
  readonly rootDir: string;
  readonly lockfile: SoundLockfile;
  readonly trackedPaths?: ReadonlySet<string>;
  readonly checkGitTracked?: boolean;
}): readonly { readonly relPath: string; readonly reason: string }[] {
  const required = collectRequiredAssetPaths(args.lockfile);
  if (required.length === 0) return [];
  const { problems, checkable } = partitionCheckablePaths(required);
  const tracked =
    args.trackedPaths ??
    (args.checkGitTracked === false
      ? null
      : queryGitTracked(args.rootDir, checkable));
  if (tracked === null) return problems;
  for (const rel of checkable) {
    if (!tracked.has(rel)) {
      problems.push({
        relPath: rel,
        reason: `Required asset "${rel}" is not tracked in Git and would be missing in a clean checkout.`,
      });
    }
  }
  return problems;
}
