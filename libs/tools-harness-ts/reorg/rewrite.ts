import { posix } from 'node:path';
import { mapPath } from '../naming/rename-plan';
import type { Finding } from '../naming/rewrite-references';
import { categoryChanges, workspaceChanges } from './manifest-changes';
import type { Plan } from './plan';
import type { Problem } from './problems';
import {
  type Change,
  exactChanges,
  overlapProblems,
  type TextEdit,
} from './text-edits';

export interface Edit extends Finding {
  readonly kind: Change['kind'];
}

export interface Rewritten {
  readonly text: string;
  readonly edits: readonly Edit[];
  readonly problems: readonly Problem[];
}

export type Rewriter = (
  file: string,
  source: string,
  edits: readonly TextEdit[]
) => Rewritten;

const EXTENSIONS = [
  '',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.d.ts',
  '.json',
  '.mjs',
  '.cjs',
  '.mts',
  '.cts',
];
const TIERS = new Set([
  '.',
  'libs',
  'pkgs',
  'apps',
  'specs',
  'product',
  'platform',
]);

const WORKSPACE_ROOT = /^(?:libs|pkgs|specs|apps)\/[^/]+/;

function relativeTarget(plan: Plan, target: string) {
  const ext = EXTENSIONS.find((suffix) => plan.targets.has(target + suffix));
  if (ext !== undefined) {
    const moved = mapPath(plan.moves, target + ext);
    const to = ext && moved.endsWith(ext) ? moved.slice(0, -ext.length) : moved;
    return { to, heuristic: TIERS.has(target) };
  }
  const untrackedWorkspace = target.match(WORKSPACE_ROOT)?.[0];
  if (untrackedWorkspace && plan.targets.has(untrackedWorkspace))
    return { to: mapPath(plan.moves, target), heuristic: true };
  return undefined;
}

function repositoryRooted(
  plan: Plan,
  token: string,
  start: number
): Change | undefined {
  const path = token.replace(/^(?:\.\.?\/)+/, '');
  const mapped = mapPath(plan.moves, path);
  if (mapped !== path)
    return {
      start,
      token,
      replacement: token.slice(0, token.length - path.length) + mapped,
      kind: 'heuristic',
    };
  return WORKSPACE_ROOT.test(path)
    ? { start, token, replacement: token, kind: 'manual' }
    : undefined;
}

function literalPart(original: string): string {
  const glob = original.indexOf('*');
  return glob === -1
    ? original.replace(/([^./])\.+$/, '$1')
    : original.slice(0, original.lastIndexOf('/', glob) + 1);
}

function relativeSpecifier(fromDir: string, target: string, token: string) {
  const path = posix.relative(fromDir, target) || '.';
  const prefix = /^\.\.?($|\/)/.test(path) ? '' : './';
  return prefix + path + (token.endsWith('/') ? '/' : '');
}

function relative(
  plan: Plan,
  file: string,
  original: string,
  start: number
): Change | undefined {
  const token = literalPart(original);
  const oldDir = posix.dirname(file);
  const newDir = posix.dirname(mapPath(plan.moves, file));
  const target = posix.join(oldDir, token).replace(/\/$/, '');
  const hit = relativeTarget(plan, target);
  if (hit === undefined) return repositoryRooted(plan, token, start);
  if (oldDir === newDir && hit.to === target) return undefined;
  return {
    start,
    token,
    replacement: relativeSpecifier(newDir, hit.to, token),
    kind: hit.heuristic ? 'heuristic' : 'resolved',
  };
}

function alternatives(keys: Iterable<string>): string {
  return (
    Array.from(keys)
      .sort((a, b) => b.length - a.length)
      .map((key) => RegExp.escape(key))
      .join('|') || '(?!)'
  );
}

function resolveToken(
  plan: Plan,
  file: string,
  token: string,
  start: number
): Change | undefined {
  if (token.startsWith('.')) return relative(plan, file, token, start);
  const replacement = plan.names.get(token) ?? plan.paths.get(token);
  if (replacement !== undefined)
    return { start, token, replacement, kind: 'resolved' };
  if (!plan.targets.has(token.replace(/^@/, '')))
    return { start, token, replacement: token, kind: 'manual' };
  return undefined;
}

function tokenMatcher(plan: Plan): RegExp {
  const names = alternatives(plan.names.keys());
  const paths = alternatives(plan.paths.keys());
  const boundary = '(?<=^|[\\s\'"/(:=!\\[,`])';
  const unknown = '(?:libs|pkgs|apps|specs)/[a-zA-Z0-9_.*${}-]*';
  return new RegExp(
    [
      `(?:${names})(?![a-zA-Z0-9-])`,
      `@${unknown}`,
      String.raw`(?<![\w.\-/])\.\.?/[\w.*~/-]*`,
      `${boundary}(?:${paths})(?![a-zA-Z0-9_-])`,
      boundary + unknown,
    ].join('|'),
    'g'
  );
}

function applyChanges(
  changes: readonly Change[],
  file: string,
  source: string
): Omit<Rewritten, 'problems'> {
  const edits: Edit[] = [];
  let text = '';
  let offset = 0;
  let line = 1;
  for (const { start, token, replacement, kind } of changes) {
    if (token === replacement && kind !== 'manual') continue;
    const untouched = source.slice(offset, start);
    line += untouched.split('\n').length - 1;
    edits.push(
      kind === 'manual'
        ? { file, line, kind, token }
        : { file, line, kind, token, replacement }
    );
    text += untouched + replacement;
    line += token.split('\n').length - 1;
    offset = start + token.length;
  }
  return { text: text + source.slice(offset), edits };
}

function byStart(changes: readonly Change[]): readonly Change[] {
  return [...changes].sort((a, b) => a.start - b.start);
}

export function createRewriter(plan: Plan): Rewriter {
  const matcher = tokenMatcher(plan);
  return (file, source, edits) => {
    const exact = exactChanges(source, edits);
    const root =
      file === 'package.json'
        ? workspaceChanges(source, plan.states.partial)
        : { changes: [], problems: [] };
    const category = plan.manifests.has(file) ? categoryChanges(source) : [];
    const claimed = byStart([...exact.changes, ...root.changes, ...category]);
    const problems = [
      ...exact.problems,
      ...root.problems,
      ...overlapProblems(file, claimed),
    ];
    if (problems.length > 0) return { text: source, edits: [], problems };
    const changes = [...claimed];
    for (const match of source.matchAll(matcher)) {
      const start = match.index;
      const end = start + match[0].length;
      if (
        claimed.some(
          (range) =>
            range.start < end && range.start + range.token.length > start
        )
      )
        continue;
      const change = resolveToken(plan, file, match[0], start);
      if (change) changes.push(change);
    }
    return { ...applyChanges(byStart(changes), file, source), problems };
  };
}
