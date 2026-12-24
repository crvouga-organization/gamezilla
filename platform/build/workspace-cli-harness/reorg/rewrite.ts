import { posix } from 'node:path';
import { mapPath } from '../naming/rename-plan';
import type { Finding } from '../naming/rewrite-references';
import type { Plan } from './plan';

export interface TextEdit {
  file: string;
  find: string;
  replace: string;
  count?: number;
}

export interface Edit extends Finding {
  kind: 'resolved' | 'heuristic' | 'manual';
}

interface Change {
  start: number;
  token: string;
  replacement: string;
  kind: Edit['kind'];
}

function exactChanges(
  file: string,
  source: string,
  edits: TextEdit[]
): Change[] {
  const changes: Change[] = [];
  for (const { find, replace, count = 1 } of edits) {
    if (!find || typeof replace !== 'string')
      throw new Error(`Invalid text edit in ${file}`);
    let found = 0;
    for (
      let at = source.indexOf(find);
      at !== -1;
      at = source.indexOf(find, at + find.length)
    ) {
      changes.push({
        start: at,
        token: find,
        replacement: replace,
        kind: 'resolved',
      });
      found++;
    }
    if (count !== found)
      throw new Error(
        `${file}: expected ${count} occurrences of ${JSON.stringify(find)}, found ${found}`
      );
  }
  return changes.sort((a, b) => a.start - b.start);
}

const extensions = [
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
const tiers = new Set([
  '.',
  'libs',
  'pkgs',
  'apps',
  'specs',
  'product',
  'platform',
]);

const workspaceRoot = /^(?:libs|pkgs|specs|apps)\/[^/]+/;

function relativeTarget(plan: Plan, target: string) {
  const ext = extensions.find((suffix) => plan.targets.has(target + suffix));
  if (ext !== undefined) {
    const moved = mapPath(plan.moves, target + ext);
    const to = ext && moved.endsWith(ext) ? moved.slice(0, -ext.length) : moved;
    return { to, heuristic: tiers.has(target) };
  }
  // Generated declarations and examples may not be tracked. Rebase them
  // only when the workspace they belong to is known, and flag for review.
  const root = target.match(workspaceRoot)?.[0];
  if (root && plan.targets.has(root))
    return { to: mapPath(plan.moves, target), heuristic: true };
  return undefined;
}

function relative(
  plan: Plan,
  file: string,
  original: string,
  start: number
): Change | undefined {
  const glob = original.indexOf('*');
  const token =
    glob === -1
      ? original.replace(/([^./])\.+$/, '$1')
      : original.slice(0, original.lastIndexOf('/', glob) + 1);
  const oldDir = posix.dirname(file);
  const newDir = posix.dirname(mapPath(plan.moves, file));
  const target = posix.join(oldDir, token).replace(/\/$/, '');
  const hit = relativeTarget(plan, target);
  if (!hit) {
    // Some config paths start with ./ but are rooted at the repository.
    const path = token.replace(/^(?:\.\.?\/)+/, '');
    const mapped = mapPath(plan.moves, path);
    if (mapped !== path)
      return {
        start,
        token,
        replacement: token.slice(0, token.length - path.length) + mapped,
        kind: 'heuristic',
      };
    if (workspaceRoot.test(path))
      return { start, token, replacement: token, kind: 'manual' };
    return;
  }
  if (oldDir === newDir && hit.to === target) return;
  const path = posix.relative(newDir, hit.to) || '.';
  const prefix = /^\.\.?($|\/)/.test(path) ? '' : './';
  const replacement = prefix + path + (token.endsWith('/') ? '/' : '');
  return {
    start,
    token,
    replacement,
    kind: hit.heuristic ? 'heuristic' : 'resolved',
  };
}

const workspaces = [
  'apps/*',
  'product/*/*',
  'product/games/*/*',
  'platform/*/*',
];

function workspaceChange(source: string, partial: boolean): Change {
  const match = /"workspaces"\s*:\s*(\[[^\]]*\])/.exec(source);
  const token = match?.[1];
  if (!match || !token) throw new Error('Missing root workspaces array');
  const previous: string[] = JSON.parse(token);
  const list = partial
    ? [...new Set([...previous, ...workspaces])]
    : workspaces;
  const replacement = JSON.stringify(list, null, 2).replaceAll('\n', '\n  ');
  return {
    start: match.index + match[0].length - token.length,
    token,
    replacement,
    kind: 'resolved',
  };
}

function alternatives(keys: Iterable<string>) {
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

export function createRewriter(plan: Plan) {
  const names = alternatives(plan.names.keys());
  const paths = alternatives(plan.paths.keys());
  const boundary = '(?<=^|[\\s\'"/(:=!\\[,`])';
  const unknown = '(?:libs|pkgs|apps|specs)/[a-zA-Z0-9_.*${}-]*';
  // Consume a relative token before considering embedded repo paths. Anchored
  // alternatives make this a single scan independent of the registry size.
  const matcher = new RegExp(
    [
      `(?:${names})(?![a-zA-Z0-9-])`,
      '@' + unknown,
      String.raw`(?<![\w.\-/])\.\.?/[\w.*~/-]*`,
      boundary + `(?:${paths})(?![a-zA-Z0-9_-])`,
      boundary + unknown,
    ].join('|'),
    'g'
  );

  return (
    file: string,
    source: string,
    edits: TextEdit[],
    report: Edit[]
  ): string => {
    // Keep offsets in the original file. Neither an inserted string nor the
    // protected portion of a spanning token is passed to the matcher again.
    const protectedRanges = exactChanges(file, source, edits);
    if (file === 'package.json') {
      protectedRanges.push(workspaceChange(source, plan.partial));
      protectedRanges.sort((a, b) => a.start - b.start);
    }
    const changes = [...protectedRanges];
    let index = 0;
    for (const match of source.matchAll(matcher)) {
      const start = match.index;
      const token = match[0];
      let range = protectedRanges[index];
      while (range && range.start + range.token.length <= start)
        range = protectedRanges[++index];
      if (range && range.start < start + token.length) continue;
      const change = resolveToken(plan, file, token, start);
      if (change) changes.push(change);
    }
    return applyChanges(changes, file, source, report);
  };
}

function applyChanges(
  changes: Change[],
  file: string,
  source: string,
  report: Edit[]
) {
  let result = '';
  let offset = 0;
  let line = 1;
  let scanned = 0;
  for (const { start, token, replacement, kind } of changes.sort(
    (a, b) => a.start - b.start
  )) {
    if (start < offset)
      throw new Error(`${file}: overlapping edits at ${start}`);
    if (token === replacement && kind !== 'manual') continue;
    while (scanned < start) if (source.charCodeAt(scanned++) === 10) line++;
    report.push(
      kind === 'manual'
        ? { file, line, kind, token }
        : { file, line, kind, token, replacement }
    );
    result += source.slice(offset, start) + replacement;
    offset = start + token.length;
  }
  return result + source.slice(offset);
}
