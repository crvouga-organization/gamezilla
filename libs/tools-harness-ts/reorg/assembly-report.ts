import type { Commit } from '../scripts/spec-ownership';
import type { Move, Tree } from './assembly-index';
import { git } from './repository';

interface DiffEntry {
  readonly status: string;
  readonly from: string;
  readonly to: string;
}

function diffEntries(root: string, before: string, after: string): DiffEntry[] {
  const tokens = git(
    root,
    '-c',
    'diff.renameLimit=0',
    'diff',
    '-M',
    '--name-status',
    '-z',
    before,
    after
  )
    .split('\0')
    .slice(0, -1)
    .values();
  const entries: DiffEntry[] = [];
  for (const status of tokens) {
    const from = tokens.next().value;
    const to = status.startsWith('R') ? tokens.next().value : from;
    if (from === undefined || to === undefined)
      throw new Error('Incomplete git diff --name-status record');
    entries.push({ status, from, to });
  }
  return entries;
}

function moveStat(root: string, sha: string, expected: number): string {
  const entries = diffEntries(root, `${sha}^`, sha);
  const exact = entries.filter(({ status }) => status === 'R100').length;
  if (exact !== expected || exact !== entries.length) {
    throw new Error(
      `Expected ${String(expected)} R100 renames in ${sha}, found ${String(exact)} among ${String(entries.length)} changes`
    );
  }
  const stat = git(root, 'diff', '--stat=100,60,3', '-M', `${sha}^`, sha);
  return `100% R100 renames (${String(exact)})\n${stat}`;
}

function groups(moves: readonly Move[]): readonly (readonly Move[])[] {
  const byTier = new Map<string, Move[]>();
  for (const move of moves) {
    const [from, to] = move;
    const [tier = '', context = ''] = to.split('/', 2);
    const group = from.startsWith('specs/')
      ? 'specs'
      : tier === 'product' && context === 'games'
        ? 'games'
        : tier;
    const existing = byTier.get(group);
    if (existing === undefined) byTier.set(group, [move]);
    else existing.push(move);
  }
  return [...byTier.values()];
}

function followedHistory(
  root: string,
  from: string,
  to: string,
  assembled: ReadonlySet<string>
): string | undefined {
  const history = git(
    root,
    '-c',
    'diff.renameLimit=0',
    'log',
    '--follow',
    '--format=%H %s',
    'HEAD',
    '--',
    to
  )
    .trimEnd()
    .split('\n');
  const last = history.findIndex(
    (line) => line !== '' && !assembled.has(line.slice(0, line.indexOf(' ')))
  );
  if (last === -1) return undefined;
  return `  ${to} (formerly ${from})\n${history
    .slice(0, last + 1)
    .map((line) => `    ${line}`)
    .join('\n')}\n`;
}

function historySamples(
  root: string,
  moves: readonly Move[],
  commits: readonly Commit[]
): string {
  const assembled = new Set(commits.map(({ sha }) => sha));
  const buckets = groups(moves);
  const samples: string[] = [];
  for (let offset = 0; offset < moves.length; offset++) {
    for (const bucket of buckets) {
      const move = bucket[offset];
      if (move === undefined) continue;
      const history = followedHistory(root, ...move, assembled);
      if (history !== undefined) samples.push(history);
      if (samples.length === 5) return samples.join('');
    }
  }
  return samples.join('');
}

export function assemblyReport(input: {
  readonly root: string;
  readonly base: string;
  readonly commits: readonly Commit[];
  readonly specMoves: readonly Move[];
  readonly otherMoves: readonly Move[];
  readonly final: Tree;
}): string {
  const { root, base, commits, specMoves, otherMoves, final } = input;
  const [, , specMove, otherMove] = commits;
  if (commits.length !== 6 || specMove === undefined || otherMove === undefined)
    throw new Error('Expected six assembly commits');
  const before = readBase(root, base);
  const candidates = [...specMoves, ...otherMoves].filter(
    ([from, to]) => before.has(from) && final.has(to)
  );
  const renames = new Map(
    diffEntries(root, base, 'HEAD')
      .filter(({ status }) => status.startsWith('R'))
      .map(({ from, to }) => [from, to])
  );
  const detected = candidates.filter(
    ([from, to]) => renames.get(from) === to
  ).length;
  const percentage =
    candidates.length === 0
      ? 'n/a'
      : `${((100 * detected) / candidates.length).toFixed(2)}%`;
  const history = historySamples(root, candidates, commits);
  return [
    'Spec ownership and both tree equality checks passed.',
    ...commits.map(
      ({ sha, subject, files }) =>
        `${sha.slice(0, 12)} ${subject} (${String(files.length)} changed paths)`
    ),
    `Spec move git diff --stat -M: ${moveStat(root, specMove.sha, specMoves.length).trimEnd()}`,
    `Package move git diff --stat -M: ${moveStat(root, otherMove.sha, otherMoves.length).trimEnd()}`,
    `git log --follow (through the first commit reachable from the base):\n${history.trimEnd()}`,
    `Squash view (git diff -M --name-status ${base} HEAD): ${String(renames.size)} renames detected. ${percentage} (${String(detected)}/${String(candidates.length)}) of planned moves present at both endpoints matched.`,
  ].join('\n');
}

function readBase(root: string, base: string): ReadonlySet<string> {
  return new Set(
    git(root, 'ls-tree', '-r', '-z', '--name-only', base).split('\0')
  );
}
