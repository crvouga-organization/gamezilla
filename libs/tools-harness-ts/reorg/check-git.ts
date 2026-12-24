// @io-wall-ok filesystem
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { type CheckResult, result, resultOf } from './check-result';
import { OLD_ROOTS } from './leftovers';
import {
  isDeletedPath,
  normalizePath,
  type Registry,
  registryMoves,
  translatePath,
} from './registry';
import {
  childDirectories,
  git,
  ignoredPaths,
  listFiles,
  pathExists,
} from './repository';

const REQUIRED_RENAME_PERCENT = 99;
const FULL_RENAME_SEARCH = [
  '-c',
  'diff.renameLimit=0',
  '-c',
  'core.quotePath=false',
];
const RENAMES_ONLY = ['-M50%', '--diff-filter=R', '--name-status'];
const LISTED_FILES = 20;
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

function readRecordedRenames(root: string, base: string): string {
  const committed = git(
    root,
    ...FULL_RENAME_SEARCH,
    'log',
    '--format=',
    ...RENAMES_ONLY,
    `${base}..HEAD`
  );
  const staged = git(
    root,
    ...FULL_RENAME_SEARCH,
    'diff',
    '--cached',
    ...RENAMES_ONLY,
    'HEAD'
  );
  return `${committed}\n${staged}`;
}

function movedFiles(root: string, base: string, registry: Registry) {
  const moves = registryMoves(registry);
  const removed = new Set(registry.removeAfterMove ?? []);
  return git(root, 'ls-tree', '-r', '-z', '--name-only', base)
    .split('\0')
    .filter((file) => !(removed.has(file) || isDeletedPath(file, registry)))
    .map((from) => ({ from, to: translatePath(from, moves) }))
    .filter(({ from, to }) => from !== to);
}

export function checkGitRenames(
  root: string,
  base: string,
  registry: Registry | null
): CheckResult {
  if (!registry)
    return result('git-renames', 'FAIL', 'registry.json not found');
  const moved = movedFiles(root, base, registry);
  const tracked = new Set(listFiles(root));
  const lost = moved.filter(
    ({ to }) => !(tracked.has(to) && pathExists(join(root, to)))
  );
  if (lost.length > 0)
    return result(
      'git-renames',
      'FAIL',
      `${String(lost.length)}/${String(moved.length)} moved files are missing at their registry destination`,
      lost.slice(0, LISTED_FILES).map(({ from, to }) => `${from} -> ${to}`)
    );
  const { pct, renamedCount, missing } = computeRenamePercent(
    moved.map(({ from }) => from),
    parseRenameStatus(readRecordedRenames(root, base))
  );
  const share = `${pct.toFixed(2)}% (${String(renamedCount)}/${String(moved.length)}) recorded as renames in one commit or in the index`;
  return pct >= REQUIRED_RENAME_PERCENT
    ? result('git-renames', 'PASS', `all files arrived, ${share}`)
    : result(
        'git-renames',
        'FAIL',
        `all files arrived, but only ${share}; commit the staged moves before the rewrites`,
        missing.slice(0, LISTED_FILES)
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
