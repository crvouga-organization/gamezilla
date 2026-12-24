// @io-wall-ok filesystem
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { type CheckResult, result, resultOf } from './check-result';
import { OLD_ROOTS } from './leftovers';
import {
  isDeletedPath,
  isWithin,
  normalizePath,
  type Registry,
  registryMoves,
  translatePath,
  workspaceMoves,
} from './registry';
import { childDirectories, git, ignoredPaths, pathExists } from './repository';

const REQUIRED_RENAME_PERCENT = 99;
const RENAME_DIFF = [
  '-c',
  'diff.renameLimit=0',
  'diff',
  '-M50%',
  '--name-status',
];
const OLD_PACKAGE = new RegExp(
  `^(apps|${OLD_ROOTS.filter((root) => root !== 'specs').join('|')})/([^/]+)(/.*)?$`
);

function lines(text: string): readonly string[] {
  return text.split('\n').filter((line) => line !== '');
}

export function parseRenameStatus(diff: string): ReadonlySet<string> {
  return new Set(
    lines(diff).flatMap((line) => {
      const [status = '', from] = line.split('\t');
      return status.startsWith('R') && from ? [from] : [];
    })
  );
}

export function computeRenamePercent(
  oldFiles: readonly string[],
  renamed: ReadonlySet<string>
) {
  const missing = oldFiles.filter((file) => !renamed.has(file));
  const renamedCount = oldFiles.length - missing.length;
  const pct =
    oldFiles.length === 0 ? 100 : (renamedCount / oldFiles.length) * 100;
  return { pct, renamedCount, missing };
}

function readRenameDiff(root: string, base: string): string {
  if (git(root, 'status', '--porcelain').trim() !== '')
    return `${git(root, ...RENAME_DIFF, base)}\n${git(root, ...RENAME_DIFF, '--cached', base)}`;
  try {
    return git(root, ...RENAME_DIFF, `${base}...HEAD`);
  } catch {
    return git(root, ...RENAME_DIFF, base, 'HEAD');
  }
}

export function checkGitRenames(
  root: string,
  base: string,
  registry: Registry | null
): CheckResult {
  if (!registry)
    return result('git-renames', 'FAIL', 'registry.json not found');
  const moving = workspaceMoves(registry).filter(({ from, to }) => from !== to);
  const removed = new Set(registry.removeAfterMove ?? []);
  const oldFiles = lines(
    git(root, 'ls-tree', '-r', '--name-only', base)
  ).filter(
    (file) =>
      !removed.has(file) &&
      !isDeletedPath(file, registry) &&
      moving.some(({ from }) => isWithin(file, from))
  );
  const { pct, renamedCount, missing } = computeRenamePercent(
    oldFiles,
    parseRenameStatus(readRenameDiff(root, base))
  );
  const passed = pct >= REQUIRED_RENAME_PERCENT;
  return result(
    'git-renames',
    passed ? 'PASS' : 'FAIL',
    `${pct.toFixed(2)}% (${String(renamedCount)}/${String(oldFiles.length)}) recorded as renames`,
    passed ? [] : missing.slice(0, 20)
  );
}

function fillGlobs(pattern: string): string {
  return pattern
    .replaceAll('**', 'a/b')
    .replaceAll('*', 'sample')
    .replaceAll('?', 'x');
}

function ignoreProbes(root: string, rule: string): readonly string[] {
  const pattern = rule.trim().replace(/^\//, '');
  if (pattern === '' || /^[#!]/.test(pattern)) return [];
  const [matched, top = '', name = '', rest = ''] =
    OLD_PACKAGE.exec(pattern) ?? [];
  if (matched === undefined) return [fillGlobs(pattern)];
  const names = name === '*' ? childDirectories(join(root, top)) : [name];
  return names
    .filter((child) => pathExists(join(root, top, child)))
    .map((child) => `${top}/${child}${fillGlobs(rest)}`);
}

export function writeIgnoreBaseline(root: string, outPath: string): number {
  const rules = join(root, '.gitignore');
  const existing = lines(
    git(
      root,
      'ls-files',
      '--others',
      '--ignored',
      '--exclude-standard',
      '--directory'
    )
  );
  const probes = existsSync(rules)
    ? readFileSync(rules, 'utf8')
        .split('\n')
        .flatMap((rule) => ignoreProbes(root, rule))
    : [];
  const ignored = ignoredPaths(root, [...new Set([...existing, ...probes])]);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(
    outPath,
    [...ignored]
      .sort()
      .map((path) => `${path}\n`)
      .join('')
  );
  return ignored.size;
}

export function checkGitignoreBaseline(
  root: string,
  file: string,
  registry: Registry | null
): CheckResult {
  if (!registry) return result('gitignore', 'FAIL', 'registry.json not found');
  const moves = registryMoves(registry);
  const pairs = lines(readFileSync(file, 'utf8'))
    .filter((path) => !isDeletedPath(normalizePath(path), registry))
    .map((from) => ({ from, to: translatePath(from, moves) }));
  const ignored = ignoredPaths(
    root,
    pairs.map(({ to }) => to)
  );
  const missing = pairs.filter(({ to }) => !ignored.has(to));
  return resultOf(
    'gitignore',
    missing.slice(0, 50).map(({ from, to }) => `${to} (from ${from})`),
    `all ${String(pairs.length)} mapped paths ignored`,
    `${String(missing.length)}/${String(pairs.length)} paths not ignored`
  );
}
