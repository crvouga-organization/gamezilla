// @io-wall-ok filesystem
import {
  existsSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { isWithin } from './registry';
import { git, isDirectory } from './repository';

const MARKER = 'reorg-rehearsal';

function markerOf(directory: string): string {
  return join(
    git(directory, 'rev-parse', '--absolute-git-dir').trimEnd(),
    MARKER
  );
}

export function isRehearsal(directory: string): boolean {
  if (!existsSync(join(directory, '.git'))) return false;
  return existsSync(markerOf(directory));
}

function requireRehearsal(directory: string): void {
  if (!isRehearsal(directory))
    throw new Error(
      `${directory} exists and was not created by reorg:rehearse; pass another --dir`
    );
}

export function resolveScratch(root: string, directory: string): string {
  mkdirSync(dirname(directory), { recursive: true });
  const real = existsSync(directory)
    ? realpathSync(directory)
    : join(
        realpathSync(dirname(directory)),
        directory.slice(dirname(directory).length + 1)
      );
  const source = realpathSync(root);
  if (isWithin(real, source) || isWithin(source, real))
    throw new Error(`The rehearsal must be outside the repository: ${real}`);
  return real;
}

export function openRehearsal(directory: string): void {
  if (!isDirectory(directory))
    throw new Error(`No rehearsal at ${directory}; run it with --keep first`);
  requireRehearsal(directory);
}

export function resetRehearsal(root: string, directory: string): void {
  const head = git(root, 'rev-parse', 'HEAD').trimEnd();
  if (existsSync(directory) && readdirSync(directory).length > 0) {
    requireRehearsal(directory);
    git(directory, 'checkout', '--quiet', '--force', '--detach', head);
    git(directory, 'clean', '-ffdxq');
    return;
  }
  git(
    root,
    'worktree',
    'add',
    '--quiet',
    '--force',
    '--detach',
    directory,
    head
  );
  writeFileSync(markerOf(directory), `${root}\n`);
}

export function removeRehearsal(root: string, directory: string): void {
  requireRehearsal(directory);
  git(root, 'worktree', 'remove', '--force', directory);
}
