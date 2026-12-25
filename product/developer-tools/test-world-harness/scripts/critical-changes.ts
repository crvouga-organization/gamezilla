// @io-wall-ok environment process
import { execFileSync, spawnSync } from 'node:child_process';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import type { FileCoverage } from 'istanbul-lib-coverage';

const root = findWorkspaceRoot(import.meta.dirname);
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
const RENAME_LIMIT = 30_000;

function gitIn(cwd: string, args: readonly string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: MAX_OUTPUT_BYTES,
  });
}

export function git(...args: string[]): string {
  return gitIn(root, args);
}

export function addedLines(diff: string): Set<number> {
  const result = new Set<number>();
  for (const [, first, length] of diff.matchAll(
    /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm
  )) {
    const start = Number(first);
    const count = Number(length ?? 1);
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(count) ||
      count > 1_000_000
    )
      throw new Error('Invalid diff hunk');
    for (let offset = 0; offset < count; offset++) result.add(start + offset);
  }
  return result;
}

function changeEndpoints(base: string | undefined, head: string | undefined) {
  if (
    !base ||
    !head ||
    ![base, head].every((value) => /^[a-f0-9]{40}$/.test(value)) ||
    head === base
  )
    throw new Error('Invalid change range');
  return { base, head };
}

function gitDescends(ancestor: string, commit: string): boolean {
  try {
    git('merge-base', '--is-ancestor', ancestor, commit);
    return true;
  } catch {
    return false;
  }
}

export function coverageRange(
  env: Readonly<Record<string, string | undefined>>,
  checkout: string,
  parents: string,
  descends: (ancestor: string, commit: string) => boolean = gitDescends
): string {
  const event = env['GITHUB_EVENT_NAME'];
  const required = ['pull_request', 'merge_group'].includes(event ?? '');
  if (!env['PR_BASE'] && !env['PR_HEAD'] && !required)
    return env['GITHUB_ACTIONS'] === 'true' ? 'HEAD^' : 'HEAD';
  const { base, head } = changeEndpoints(env['PR_BASE'], env['PR_HEAD']);
  if (required && checkout !== env['GITHUB_SHA'])
    throw new Error('Checked-out revision changed');
  return candidateRange({ event, parents, checkout, base, head, descends });
}

function candidateRange({
  event,
  parents,
  checkout,
  base,
  head,
  descends,
}: {
  event: string | undefined;
  parents: string;
  checkout: string;
  base: string;
  head: string;
  descends: (ancestor: string, commit: string) => boolean;
}) {
  if (event === 'pull_request')
    return rangeFromCheckedOutMerge({
      parents,
      checkout,
      base,
      head,
      descends,
    });
  if (checkout !== head) throw new Error('Unexpected checkout for coverage');
  return base + '...' + head;
}

function rangeFromCheckedOutMerge({
  parents,
  checkout,
  base,
  head,
  descends,
}: {
  parents: string;
  checkout: string;
  base: string;
  head: string;
  descends: (ancestor: string, commit: string) => boolean;
}) {
  const [first, second, ...extra] = parents.split(' ');
  if (
    first === undefined ||
    second !== head ||
    extra.length > 0 ||
    !/^[a-f0-9]{40}$/.test(first) ||
    (first !== base && !descends(base, first))
  )
    throw new Error('PR merge parents changed');
  return first + '..' + checkout;
}

type ChangeSource = {
  readonly ref: string;
  readonly cwd: string;
  readonly renameLimit: number;
};

function renameAwareDiff(
  { ref, cwd, renameLimit }: ChangeSource,
  options: readonly string[],
  paths: readonly string[]
): string {
  const { error, status, stdout, stderr } = spawnSync(
    'git',
    [
      '--literal-pathspecs',
      'diff',
      '--no-ext-diff',
      '--find-renames',
      '-l' + String(renameLimit),
      ...options,
      ref,
      '--',
      ...paths,
    ],
    {
      cwd,
      encoding: 'utf8',
      maxBuffer: MAX_OUTPUT_BYTES,
      env: { ...process.env, LC_ALL: 'C' },
    }
  );
  if (error) throw error;
  if (status !== 0) throw new Error('Cannot compare ' + ref + ': ' + stderr);
  if (stderr.includes('rename detection was skipped'))
    throw new Error(
      'Git skipped rename detection for ' + ref + ': ' + stderr.trim()
    );
  return stdout;
}

function changedPaths(source: ChangeSource): Map<string, readonly string[]> {
  const fields = renameAwareDiff(source, ['--name-status', '-z'], [])
    .split('\0')
    .values();
  const changed = new Map<string, readonly string[]>();
  for (const status of fields) {
    if (status === '') break;
    const { value: base } = fields.next();
    const head = status.startsWith('R') ? fields.next().value : base;
    if (!base || !head) throw new Error('Invalid change listing');
    changed.set(head, base === head ? [head] : [base, head]);
  }
  return changed;
}

export function changedFiles(
  ref: string,
  { cwd = root, renameLimit = RENAME_LIMIT } = {}
) {
  const source = { ref, cwd, renameLimit };
  const changed = changedPaths(source);
  const untracked = new Set(
    gitIn(cwd, ['ls-files', '--others', '--exclude-standard', '-z']).split('\0')
  );
  return (path: string) => {
    if (untracked.has(path)) return undefined;
    const paths = changed.get(path);
    return paths
      ? addedLines(renameAwareDiff(source, ['--text', '-U0'], paths))
      : new Set<number>();
  };
}

export function intersectsChanges(
  first: number,
  last: number,
  lines: ReadonlySet<number>
): boolean {
  if (
    !Number.isSafeInteger(first) ||
    !Number.isSafeInteger(last) ||
    last < first ||
    last - first > 1_000_000
  )
    throw new Error('Invalid statement range');
  for (let line = first; line <= last; line++) if (lines.has(line)) return true;
  return false;
}

export function collectChanged(
  file: FileCoverage,
  lines: Set<number> | undefined,
  misses: string[]
): readonly [number, number] {
  let total = 0;
  let hit = 0;
  for (const [id, range] of Object.entries(file.statementMap)) {
    if (lines && !intersectsChanges(range.start.line, range.end.line, lines))
      continue;
    total++;
    if ((file.s[id] ?? 0) > 0) hit++;
    else misses.push(file.path + '#' + String(range.start.line));
  }
  return [hit, total];
}
