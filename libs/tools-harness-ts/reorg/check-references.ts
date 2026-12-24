// @io-wall-ok filesystem
import { lstatSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { type CheckResult, result, resultOf } from './check-result';
import planDocument from './plan-document.json';
import {
  appPath,
  normalizePath,
  type Registry,
  registryMoves,
  reverseMoves,
  translatePath,
} from './registry';
import { listFiles } from './repository';

const PACKAGE_ROOTS = ['libs', 'pkgs'] as const;
const OLD_SCOPES = PACKAGE_ROOTS.map((root) => `@${root}/`);
const LISTED_FILES = 50;
const BINARY_PROBE_BYTES = 8192;

export interface ReferenceExemptions {
  readonly registryPath: string | null;
  readonly isAllowed: (oldPath: string) => boolean;
}

export function isExemptFromOldRefCheck(
  path: string,
  registryPath: string | null
): boolean {
  const name = normalizePath(path);
  const engine = registryPath === null ? null : posix.dirname(registryPath);
  if (name === planDocument.path || name === registryPath) return true;
  if (engine !== null && posix.basename(engine) === 'reorg')
    if (name.startsWith(`${engine}/`)) return true;
  return (
    /(?:^|\/)(?:CHANGELOG|HISTORY|RELEASES)[^/]*\.md$/i.test(name) ||
    /^docs\/(?:release-history|releases|audits)\//.test(name) ||
    /(?:^|\/)release-history\//.test(name)
  );
}

export function buildOldRefPattern(registry: Registry | null): RegExp {
  const renamed = (registry?.apps ?? [])
    .filter((app) => normalizePath(app.oldPath) !== appPath(app))
    .map((app) => app.oldPath);
  const deleted = (registry?.deleted ?? []).filter((path) =>
    path.startsWith('apps/')
  );
  const apps = new Set([...renamed, ...deleted].map(normalizePath));
  return new RegExp(
    [
      ...OLD_SCOPES,
      `(?<![A-Za-z0-9_@-])(?:${PACKAGE_ROOTS.join('|')})/[A-Za-z0-9][A-Za-z0-9._-]*(?![A-Za-z0-9_-])`,
      ...[...apps]
        .sort()
        .map(
          (app) => `(?<![A-Za-z0-9_@-])${RegExp.escape(app)}(?![A-Za-z0-9_-])`
        ),
    ].join('|'),
    'g'
  );
}

export function countOldReferencesInText(
  text: string,
  pattern: RegExp
): number {
  return [...text.matchAll(pattern)].length;
}

function textOf(path: string): string {
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) return '';
  const buffer = readFileSync(path);
  return buffer.subarray(0, BINARY_PROBE_BYTES).includes(0)
    ? ''
    : buffer.toString('utf8');
}

export function checkOldReferences(
  root: string,
  registry: Registry | null,
  { registryPath, isAllowed }: ReferenceExemptions
): CheckResult {
  const pattern = buildOldRefPattern(registry);
  const backwards = registry ? reverseMoves(registryMoves(registry)) : [];
  const allowed = (path: string) =>
    isAllowed(path) || isAllowed(translatePath(path, backwards));
  const hits = listFiles(root)
    .filter((path) => !isExemptFromOldRefCheck(path, registryPath))
    .map((path) => ({
      path,
      count: countOldReferencesInText(textOf(join(root, path)), pattern),
    }))
    .filter(({ count, path }) => count > 0 && !allowed(path));
  const details = hits
    .slice(0, LISTED_FILES)
    .map(({ path, count }) => `${path}: ${String(count)}`);
  if (hits.length > LISTED_FILES)
    details.push(`... and ${String(hits.length - LISTED_FILES)} more files`);
  return resultOf(
    'old-references',
    details,
    'no old refs found',
    `${String(hits.length)} files contain old refs`
  );
}

export function compareStoredNameLists(
  beforeText: string,
  afterText: string
): CheckResult {
  const names = (text: string) =>
    new Set(text.split(/\r?\n/).filter((line) => line !== ''));
  const before = names(beforeText);
  const after = names(afterText);
  const removed = [...before].filter((name) => !after.has(name)).sort();
  const added = [...after].filter((name) => !before.has(name)).sort();
  if (removed.length + added.length === 0)
    return result(
      'stored-names',
      'PASS',
      `stored-name lists match (${String(before.size)} entries)`
    );
  return result(
    'stored-names',
    'FAIL',
    `stored-name lists differ (-${String(removed.length)}/+${String(added.length)})`,
    [
      ...removed.slice(0, 25).map((name) => `- ${name}`),
      ...added.slice(0, 25).map((name) => `+ ${name}`),
    ]
  );
}
