import { posix } from 'node:path';
import { mapPath } from '../naming/rename-plan';
import type { Finding } from '../naming/rewrite-references';
import { categoryChanges, workspaceChanges } from './manifest-changes';
import type { Plan } from './plan';
import type { Problem } from './problems';
import { parentDirectories } from './repository';
import {
  type Change,
  exactChanges,
  overlapProblems,
  type TextEdit,
} from './text-edits';

export interface Edit extends Finding {
  readonly kind: Change['kind'];
}

interface Rewritten {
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

const EMPTIED = new Set(['libs', 'pkgs']);
const HIDDEN_ROOT = /^(?:node_modules|\.[a-z][\w-]*)(?=\/|$)/;
const WORKSPACE_ROOT = /^(?:libs|pkgs|specs|apps)\/[^/]+/;

interface Target {
  readonly to: string;
  readonly extension: string;
  readonly heuristic: boolean;
}

function inUntrackedRoot(plan: Plan, target: string): boolean {
  const folder = target.match(HIDDEN_ROOT)?.[0];
  return folder !== undefined && !plan.targets.has(folder);
}

function relativeTarget(
  plan: Plan,
  target: string,
  directoryOnly: boolean
): Target | undefined {
  const extension = directoryOnly
    ? undefined
    : EXTENSIONS.find((suffix) => plan.tracked.has(target + suffix));
  if (extension !== undefined)
    return {
      to: mapPath(plan.moves, target + extension),
      extension,
      heuristic: false,
    };
  const workspace = target.match(WORKSPACE_ROOT)?.[0];
  const known = plan.targets.has(target);
  if (!known && !(workspace && plan.targets.has(workspace))) return undefined;
  return {
    to: mapPath(plan.moves, target),
    extension: '',
    heuristic: !known || TIERS.has(target),
  };
}

function withoutDots(token: string): string {
  return token.replace(/^(?:\.\.?\/)+/, '');
}

function existsOnlyFromRoot(plan: Plan, target: string, token: string) {
  const path = withoutDots(token).replace(/\/$/, '');
  return (
    !plan.targets.has(target) &&
    plan.targets.has(path) &&
    mapPath(plan.moves, path) !== path
  );
}

function repositoryRooted(
  plan: Plan,
  token: string,
  start: number
): Change | undefined {
  const path = withoutDots(token);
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

function withoutExtension({ to, extension }: Target): string {
  return extension !== '' && to.endsWith(extension)
    ? to.slice(0, -extension.length)
    : to;
}

function relativeSpecifier(fromDir: string, hit: Target, token: string) {
  const path = withoutExtension({
    ...hit,
    to: posix.relative(fromDir, hit.to) || '.',
  });
  const prefix = /^\.\.?($|\/)/.test(path) ? '' : './';
  return prefix + path + (token.endsWith('/') ? '/' : '');
}

function resolveFrom(directory: string, token: string): string {
  return posix.join(directory, token).replace(/\/$/, '');
}

function relative(
  plan: Plan,
  file: string,
  original: string,
  start: number
): Change | undefined {
  const token = literalPart(original);
  const target = resolveFrom(posix.dirname(file), token);
  if (EMPTIED.has(target))
    return { start, token, replacement: token, kind: 'manual' };
  const hit = inUntrackedRoot(plan, target)
    ? { to: target, extension: '', heuristic: true }
    : relativeTarget(plan, target, token.endsWith('/'));
  if (
    hit === undefined ||
    (hit.extension === '' && existsOnlyFromRoot(plan, target, token))
  )
    return repositoryRooted(plan, token, start);
  const newDir = posix.dirname(mapPath(plan.moves, file));
  if (resolveFrom(newDir, token) === withoutExtension(hit)) return undefined;
  return {
    start,
    token,
    replacement: relativeSpecifier(newDir, hit, token),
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

function alreadyMoved(before: string, replacement: string): boolean {
  return parentDirectories(replacement).some(
    (directory) => directory.includes('/') && before.endsWith(`${directory}/`)
  );
}

function resolveToken(
  plan: Plan,
  file: string,
  source: string,
  { 0: token, index: start }: RegExpExecArray
): Change | undefined {
  if (token.startsWith('.')) return relative(plan, file, token, start);
  const replacement = plan.names.get(token) ?? plan.paths.get(token);
  if (replacement !== undefined)
    return alreadyMoved(source.slice(0, start), replacement)
      ? undefined
      : { start, token, replacement, kind: 'resolved' };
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
      const change = resolveToken(plan, file, source, match);
      if (change) changes.push(change);
    }
    return { ...applyChanges(byStart(changes), file, source), problems };
  };
}
