import { repositoryWorkspace, tierOf } from './workspace-model';

const TITLE_MAX_LENGTH = 72;

const TITLE_PATTERN =
  /^(feat|fix|refactor|test|chore|docs|perf|ci|spec)(\([a-z0-9./-]+\))?!?: \S.*$/;
export function validateCommitMessage(message: string): readonly string[] {
  const lines = message.replaceAll('\r\n', '\n').trimEnd().split('\n');
  const header = lines[0] ?? '';
  const violations: string[] = [];
  if (header.trim().length === 0) return ['Commit message is empty.'];
  if (!TITLE_PATTERN.test(header)) {
    violations.push(
      'Header must be `<type>(<scope>): <summary>` with type feat|fix|refactor|test|chore|docs|perf|ci|spec.'
    );
  }
  if (header.length > TITLE_MAX_LENGTH) {
    violations.push(
      `Header is ${String(header.length)} chars; the limit is ${String(TITLE_MAX_LENGTH)}.`
    );
  }
  if (header.trimEnd().endsWith('.')) {
    violations.push('Header must not end with a full stop.');
  }
  if (lines.length > 1 && (lines[1] ?? '').trim() !== '') {
    violations.push('Leave a blank line between the header and the body.');
  }
  return violations;
}

export function isSpecFile(path: string): boolean {
  return /\.feature$|^(?:(?:product|platform)\/[^/]+\/|product\/games\/[^/]+\/)?specs\//.test(
    path
  );
}

function pathScope(path: string) {
  const [head = '', next, game] = path.split('/');
  if (head === 'product' && next === 'games') return game;
  return tierOf(head) || head === 'packages' || head === 'specs' ? next : head;
}

function scopeOf(path: string): string | null {
  if (!path.includes('/')) return null;
  const pkg = repositoryWorkspace().owner(path);
  const segment =
    (pkg?.context && (pkg.game ?? pkg.context)) ?? pathScope(path);
  const scope = (segment ?? '').toLowerCase().replaceAll(/[^a-z0-9./-]/gu, '-');
  return scope.length > 0 ? scope : null;
}

function isDocPath(path: string): boolean {
  return /\.mdx?$/u.test(path);
}

function isTestPath(path: string): boolean {
  return /(^|\/)(tests?|__tests__)\/|\.(test|spec)\.[cm]?[jt]sx?$/u.test(path);
}

function isCiPath(path: string): boolean {
  return path.startsWith('.github/');
}

function commitType(unique: readonly string[]): string {
  if (unique.every((path) => isSpecFile(path))) return 'spec';
  if (unique.every(isDocPath)) return 'docs';
  if (unique.every(isCiPath)) return 'ci';
  if (unique.every((path) => isTestPath(path) || isDocPath(path)))
    return 'test';
  return 'chore';
}

function commitScope(unique: readonly string[]): string {
  const scopes = new Set(unique.map(scopeOf));
  const [only] = scopes;
  return scopes.size === 1 && only !== null && only !== undefined
    ? `(${only})`
    : '';
}

function commitSubject(unique: readonly string[]): string {
  const [first] = unique;
  return unique.length === 1 && first !== undefined
    ? `update ${first.split('/').at(-1) ?? first}`
    : `update ${String(unique.length)} files`;
}

export function generateCommitMessage(paths: readonly string[]): string {
  const unique = [...new Set(paths)].sort();
  const type = commitType(unique);
  const subject = commitSubject(unique);
  const header = `${type}${commitScope(unique)}: ${subject}`;
  if (header.length <= TITLE_MAX_LENGTH) return header;
  const bare = `${type}: ${subject}`;
  return bare.length <= TITLE_MAX_LENGTH
    ? bare
    : `${type}: update ${String(unique.length)} files`;
}
