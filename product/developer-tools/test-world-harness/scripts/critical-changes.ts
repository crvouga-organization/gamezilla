// @io-wall-ok process
import { execFileSync } from 'node:child_process';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';

const root = findWorkspaceRoot(import.meta.dirname);

export function git(...args: string[]): string {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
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

export function changedFiles(ref: string) {
  const paths = git(
    'diff',
    '--no-renames',
    '--name-only',
    '-z',
    ref,
    '--'
  ).split('\0');
  const untracked = new Set(
    git('ls-files', '--others', '--exclude-standard', '-z').split('\0')
  );
  const changed = new Set(paths);
  return (path: string) => {
    if (untracked.has(path)) return undefined;
    if (!changed.has(path)) return new Set<number>();
    return addedLines(
      git(
        'diff',
        '--no-renames',
        '--no-ext-diff',
        '--text',
        '-U0',
        ref,
        '--',
        path
      )
    );
  };
}
