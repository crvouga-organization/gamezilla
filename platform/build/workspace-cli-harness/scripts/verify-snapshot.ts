// @io-wall-ok filesystem process environment

import { execFile, execFileSync } from 'node:child_process';
import {
  closeSync,
  constants,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import { clearGitRepositoryPaths } from '@platform/fs-server/isolated-git';
import { removeTree } from '@platform/fs-server/remove-tree';
import { hostRuntime } from '@platform/os-server/host';
import { lastSegment, slashPath } from '@platform/os-shared/slash-path';
import { workspaceDirectories } from './workspace-globs';

function git(root: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }).trim();
}

function inputPaths(source: string, container: string): string[] {
  const inventory = join(container, 'input-paths');
  const output = openSync(inventory, 'w');
  try {
    execFileSync(
      'git',
      ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
      { cwd: source, stdio: ['ignore', output, 'pipe'] }
    );
    return readFileSync(inventory, 'utf8').split('\0').filter(Boolean);
  } finally {
    closeSync(output);
    rmSync(inventory, { force: true });
  }
}

function copyInput(source: string, destination: string): void {
  if (!existsSync(source)) return;
  cpSync(source, destination, {
    recursive: true,
    verbatimSymlinks: true,
    mode: constants.COPYFILE_FICLONE,
    filter: (path) =>
      !['.cache', '.git', '.turbo', '.vite'].includes(lastSegment(path)),
  });
}

async function copyGit(source: string, destination: string): Promise<void> {
  const common = git(source, [
    'rev-parse',
    '--path-format=absolute',
    '--git-common-dir',
  ]);
  const local = git(source, ['rev-parse', '--absolute-git-dir']);
  const target = join(destination, '.git');
  const head = git(source, ['rev-parse', 'HEAD']);
  const refs = git(source, ['show-ref']);
  const index = readFileSync(
    git(source, ['rev-parse', '--path-format=absolute', '--git-path', 'index'])
  );
  const deleted = execFileSync('git', ['ls-files', '--deleted', '-z'], {
    cwd: source,
    maxBuffer: 64 * 1024 * 1024,
  });
  await copyDependencyTree(join(common, 'objects'), join(target, 'objects'));
  for (const name of [
    'shallow',
    ...readdirSync(local).filter((file) => file.startsWith('sharedindex.')),
  ]) {
    const path = join(name === 'shallow' ? common : local, name);
    if (existsSync(path)) copyInput(path, join(target, name));
  }
  await writeFile(join(target, 'HEAD'), `${head}\n`);
  await writeFile(join(target, 'packed-refs'), `${refs}\n`);
  await mkdir(join(target, 'refs'));
  await writeFile(join(target, 'index'), index);
  await writeFile(
    join(target, 'config'),
    '[core]\n\trepositoryformatversion = 0\n\tbare = false\n'
  );
  if (deleted.length > 0) reflectDeletions(destination, deleted);
}

function reflectDeletions(destination: string, deleted: Buffer): void {
  const env = { ...process.env };
  clearGitRepositoryPaths(env);
  execFileSync('git', ['update-index', '--force-remove', '-z', '--stdin'], {
    cwd: destination,
    env,
    input: deleted,
  });
}

async function copyDependencyTree(
  source: string,
  destination: string
): Promise<void> {
  if (!existsSync(source)) return;
  await mkdir(dirname(destination), { recursive: true });
  const flags =
    hostRuntime.platform === 'darwin' ? ['-cR'] : ['-a', '--reflink=auto'];
  await promisify(execFile)('cp', [...flags, source, destination]);
  for (const cache of ['.cache', '.turbo', '.vite'])
    removeTree(join(destination, cache));
}

async function copyDependencies(
  source: string,
  destination: string
): Promise<void> {
  await copyDependencyTree(
    join(source, 'node_modules'),
    join(destination, 'node_modules')
  );
  for (const dir of workspaceDirectories(source)) {
    const path = join(dir, 'node_modules');
    await copyDependencyTree(join(source, path), join(destination, path));
  }
}

export async function createVerifySnapshot(source: string): Promise<string> {
  const container = mkdtempSync(join(tmpdir(), 'verify-run-'));
  const destination = join(container, 'workspace');
  mkdirSync(destination);
  try {
    const paths = inputPaths(source, container);
    for (const path of new Set(paths))
      copyInput(join(source, path), join(destination, path));
    await copyGit(source, destination);
    await copyDependencies(source, destination);
    rebaseLinks(destination, source, destination);
    return destination;
  } catch (error) {
    removeTree(container, { whenLocked: 'leave' });
    throw error;
  }
}

const MAX_REBASED_DIRECTORIES = 1_000_000;

function subdirectories(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== '.git')
    .map((entry) => join(directory, entry.name));
}

function rebaseDirectoryLinks(
  directory: string,
  source: string,
  destination: string
): void {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isSymbolicLink()) continue;
    const path = join(directory, entry.name);
    const link = readlinkSync(path);
    if (!link.startsWith(`${source}/`)) continue;
    rmSync(path);
    symlinkSync(
      slashPath(
        relative(dirname(path), resolve(destination, relative(source, link)))
      ),
      path
    );
  }
}

function rebaseLinks(
  directory: string,
  source: string,
  destination: string
): void {
  const pending = [directory];
  for (let visited = 0; visited < MAX_REBASED_DIRECTORIES; visited++) {
    const next = pending.pop();
    if (next === undefined) return;
    rebaseDirectoryLinks(next, source, destination);
    pending.push(...subdirectories(next));
  }
  if (pending.length > 0)
    throw new Error(
      `rebaseLinks: ${directory} holds more than ${String(MAX_REBASED_DIRECTORIES)} directories`
    );
}
