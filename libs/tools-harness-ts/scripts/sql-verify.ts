// @io-wall-ok process
import { join } from 'node:path';
import { unwindBounded } from './bounded-walk';
import { listFiles, REPO_ROOT, readText } from './lint-package-inputs';
import { analyzeSqlStatements, type SqlDiagnostic } from './sql-analyze';
import { isEngineSqlPath } from './sql-boundary';
import { loadSqlCatalog, type SqlCatalog } from './sql-catalog';
import { discoverSql, type SqlIssue, type SqlStatement } from './sql-resolve';

export type SqlVerifySource = {
  readonly path: string;
  readonly text: string;
};

export type SqlVerifyOptions = {
  readonly catalog?: SqlCatalog;
  readonly read?: (path: string) => string | null;
  readonly engine?: (path: string) => boolean;
};

function readRepo(path: string): string | null {
  if (path.includes('..')) return null;
  return readText(join(REPO_ROOT, path));
}

export function explainSql(
  sources: readonly SqlVerifySource[],
  options: SqlVerifyOptions = {}
): {
  readonly statements: readonly SqlStatement[];
  readonly issues: readonly SqlIssue[];
} {
  return discoverSql({
    sources,
    read: (path) => options.read?.(path) ?? readRepo(path),
    engine: options.engine ?? isEngineSqlPath,
  });
}

const SQL_WORDS = [
  'select',
  'insert',
  'update',
  'delete',
  'with',
  'pragma',
  'create',
  'drop',
  'alter',
  'begin',
  'commit',
  'rollback',
  'vacuum',
  'explain',
] as const;

function isIdentChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95 ||
    code === 36
  );
}

function isGap(code: number): boolean {
  return code === 32 || code === 9 || code === 10;
}

function tagBefore(text: string, tick: number): boolean {
  const cursor = unwindBounded(tick - 1, (at) =>
    at > 0 && isGap(text.charCodeAt(at)) ? at - 1 : undefined
  );
  const before = text.charCodeAt(cursor);
  return isIdentChar(before) || before === 62;
}

function quoteMatches(
  text: string,
  quote: string,
  matches: (at: number) => boolean
): boolean {
  let from = 0;
  for (let step = 0; step <= text.length; step++) {
    const at = text.indexOf(quote, from);
    if (at < 0) return false;
    if (matches(at)) return true;
    from = at + 1;
  }
  return false;
}

function hasTaggedTemplate(text: string): boolean {
  return quoteMatches(text, '`', (tick) => tick > 0 && tagBefore(text, tick));
}

function sqlWordAt(text: string, start: number): boolean {
  const cursor = unwindBounded(start, (at) =>
    at < text.length && isGap(text.charCodeAt(at)) ? at + 1 : undefined
  );
  const slice = text.slice(cursor, cursor + 12).toLowerCase();
  return SQL_WORDS.some(
    (word) =>
      slice.startsWith(word) && !isIdentChar(slice.charCodeAt(word.length))
  );
}

function hasSqlLiteral(text: string): boolean {
  return ["'", '"', '`'].some((quote) =>
    quoteMatches(text, quote, (at) => sqlWordAt(text, at + 1))
  );
}

const SQL_SNIPPETS = [
  'raw(',
  'unsafe(',
  'ident(',
  'idents(',
  'new Sql',
  'sql(',
  'sql<',
  'bun:sqlite',
  'better-sqlite3',
  "from 'pg'",
  'from "pg"',
  "from 'postgres'",
  'from "postgres"',
  'defineTable(',
  '.query(',
  '.exec(',
  '.prepare(',
] as const;

function mayContainSql(text: string): boolean {
  if (hasTaggedTemplate(text)) return true;
  if (SQL_SNIPPETS.some((snippet) => text.includes(snippet))) return true;
  return hasSqlLiteral(text);
}

export function sqlVerifyViolations(
  sources: readonly SqlVerifySource[],
  options: SqlVerifyOptions = {}
): string[] {
  const relevant = sources.filter((source) => mayContainSql(source.text));
  if (relevant.length === 0) return [];
  const discovered = explainSql(relevant, options);
  const catalog =
    discovered.statements.length === 0
      ? null
      : (options.catalog ?? loadSqlCatalog());
  const analyzed =
    catalog === null
      ? []
      : analyzeSqlStatements(discovered.statements, catalog);
  return [
    ...discovered.issues.map((issue) => formatSqlDiagnostic(issue)),
    ...analyzed.map((issue) => formatSqlDiagnostic(issue)),
  ];
}

export function formatSqlDiagnostic(issue: SqlIssue | SqlDiagnostic): string {
  return `${issue.path}:${String(issue.line)}: ${issue.rule}: ${issue.detail}`;
}

function candidateSources(): SqlVerifySource[] {
  const listed = listFiles(['*.ts', '*.tsx']);
  if (listed === null) throw new Error('git ls-files failed');
  return listed.flatMap((path) => {
    const text = readRepo(path);
    return text === null || !mayContainSql(text) ? [] : [{ path, text }];
  });
}

if (import.meta.main) {
  const sources = candidateSources();
  const violations = sqlVerifyViolations(sources);
  const summary = JSON.stringify({
    files: sources.length,
    violations: violations.length,
  });
  process.stdout.write(`${[summary, ...violations].join('\n')}\n`);
  process.exitCode = violations.length === 0 ? 0 : 1;
}
