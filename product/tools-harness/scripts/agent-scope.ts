// @io-wall-ok process filesystem
import { spawnSync } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { git, owner, workspaces } from './agent-files';
import type { Report } from './agent-output';

function manifests() {
  return git(
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude-standard',
    '--',
    ':(glob)apps/*/package.json',
    ':(glob)product/*/package.json',
    ':(glob)platform/*/package.json'
  )
    .split('\0')
    .filter(
      (p) =>
        p &&
        !p.includes('/.') &&
        lstatSync(p, { throwIfNoEntry: false })?.isFile()
    )
    .sort();
}

function committedChange(dir: string, tip: string) {
  return spawnSync(
    'git',
    [
      '--no-lazy-fetch',
      '--literal-pathspecs',
      'diff',
      '--quiet',
      '--no-ext-diff',
      '--no-textconv',
      '--no-renames',
      'HEAD...' + tip,
      '--',
      dir,
    ],
    {
      stdio: 'ignore',
      timeout: 1000,
    }
  ).status;
}

function overlaps(dir: string) {
  const issues = new Set<string>();
  let incomplete = false;
  let remaining = 16;
  for (const record of git('worktree', 'list', '--porcelain', '-z').split(
    '\0\0'
  )) {
    const fields = record.split('\0');
    if (fields.some((field) => field.startsWith('prunable'))) continue;
    const issue =
      /^branch refs\/heads\/(?:factory\/issue-|t3\/fix-issue-)([1-9]\d*)(?:-.*)?$/.exec(
        fields.find((field) => field.startsWith('branch ')) ?? ''
      )?.[1];
    if (!issue) continue;
    const tip = fields.find((f) => /^HEAD [a-f0-9]{40,64}$/.test(f))?.slice(5);
    if (!tip || remaining <= 0) {
      incomplete = true;
      continue;
    }
    remaining -= 1;
    const status = committedChange(dir, tip);
    if (status === 1) issues.add('#' + issue);
    else if (status !== 0) incomplete = true;
  }
  return [
    ...[...issues].sort().map((id) => 'Possible overlap ' + id),
    ...(incomplete ? ['Local overlap scan incomplete'] : []),
  ];
}

export function scope(path?: string): Report {
  const dir = owner(path ?? '');
  if (!dir) throw new Error('Use scope --path inside apps, libs or platform');
  const all = workspaces(manifests());
  const target = all.find((w) => w.dir === dir);
  if (!target) throw new Error('Unknown workspace ' + dir);
  const users = all.filter((w) => Object.hasOwn(w.deps, target.name));
  return {
    rows: [
      dir + '/package.json ' + target.name + ' [' + target.category + ']',
      ...overlaps(dir),
      'Declared consumers ' + users.length,
      ...users.map((w) => w.dir),
    ],
    note: 'Local issue commits only. Check claimed labels and open PRs.',
  };
}
