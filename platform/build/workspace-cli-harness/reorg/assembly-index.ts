// @io-wall-ok process
import { execFileSync } from 'node:child_process';
import { git } from './repository';

export type Tree = ReadonlyMap<string, string>;
export type Move = readonly [from: string, to: string];

export function readTree(root: string, ref: string): Tree {
  const entries = git(root, 'ls-tree', '-r', '-z', ref)
    .split('\0')
    .filter(Boolean);
  return new Map(
    entries.map((entry) => {
      const separator = entry.indexOf('\t');
      return [entry.slice(separator + 1), entry.slice(0, separator)];
    })
  );
}

function updateIndex(root: string, entries: readonly string[]): void {
  if (entries.length === 0) return;
  execFileSync('git', ['update-index', '-z', '--index-info'], {
    cwd: root,
    input: `${entries.join('\0')}\0`,
  });
}

function removals(root: string, paths: readonly string[]): string[] {
  if (paths.length === 0) return [];
  const oidLength = git(root, 'rev-parse', 'HEAD').trimEnd().length;
  const nullOid = '0'.repeat(oidLength);
  return paths.map((path) => `0 ${nullOid}\t${path}`);
}

export function stageChanges(
  root: string,
  target: string,
  tree: Tree,
  select: (path: string) => boolean
): void {
  const paths = git(
    root,
    'diff',
    '--cached',
    '--no-renames',
    '--name-only',
    '-z',
    target
  )
    .split('\0')
    .filter((path) => path !== '' && select(path));
  const deleted: string[] = [];
  const written: string[] = [];
  for (const path of paths) {
    const entry = tree.get(path);
    if (entry === undefined) deleted.push(path);
    else written.push(`${entry}\t${path}`);
  }
  updateIndex(root, [...removals(root, deleted), ...written]);
}

export function stageMoves(root: string, moves: readonly Move[], tip: Tree) {
  const deleted: string[] = [];
  const written: string[] = [];
  for (const [from, to] of moves) {
    const entry = tip.get(from);
    if (entry === undefined || tip.has(to)) {
      throw new Error(
        `Expected a tracked source and unused destination: ${from} -> ${to}`
      );
    }
    deleted.push(from);
    written.push(`${entry}\t${to}`);
  }
  updateIndex(root, [...removals(root, deleted), ...written]);
}
