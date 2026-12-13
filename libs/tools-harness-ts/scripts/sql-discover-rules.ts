import ts from 'typescript';
import { walkSyntax } from './bounded-walk';
import { isFixtureSqlPath } from './sql-boundary';
import { resolveValue } from './sql-eval';
import type { Scope } from './sql-eval-base';
import { builtinOf } from './sql-eval-calls';
import { unwrap } from './sql-lexical';
import { importedNames, type ModuleFacts, SQL_FILE } from './sql-modules';
import { methodName } from './sql-syntax';
import { literalsOf, type Value } from './sql-value';

export type SqlIssue = {
  readonly path: string;
  readonly line: number;
  readonly rule: string;
  readonly detail: string;
};

export type Finding = {
  readonly rule: string;
  readonly detail: string;
};

const SQL_REHYDRATE = new Set([
  SQL_FILE,
  'libs/app-root-shared-ts/src/wrap-sql-client.ts',
  'libs/app-root-shared-ts/src/test-local-sql.ts',
  'pkgs/sync-engine-client-ts/src/local-scope-hash.ts',
  'pkgs/sync-engine-shared-ts/src/managed-columns.ts',
  'pkgs/sql-client-sqlite-web-shared-ts/src/sql-wire.ts',
  'pkgs/sql-client-sqlite-web-client-ts/src/sql-host-entry.ts',
]);
const DRIVERS = new Set(['bun:sqlite', 'better-sqlite3', 'pg', 'postgres']);
const EXEC_METHODS = new Set(['query', 'run', 'exec', 'prepare', 'all', 'get']);
const VERBS =
  /^(?:select|insert|update|delete|with|pragma|create|drop|alter|begin|commit|rollback|vacuum|explain)\b/i;
const FIXTURE_DDL =
  /^(?:create|drop|alter|pragma|begin|commit|rollback|savepoint|release|vacuum)\b/i;
const CONCATENATION_LIMIT = 256;

export function lineOf(node: ts.Node): number {
  const source = node.getSourceFile();
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}

export function issueAt(node: ts.Node, finding: Finding): SqlIssue {
  const path = node.getSourceFile().fileName;
  return { path, line: lineOf(node), ...finding };
}

function looksLikeSql(text: string): boolean {
  return VERBS.test(text.trim());
}

function literalHead(node: ts.Expression): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    return node.text;
  return ts.isTemplateExpression(node) ? node.head.text : null;
}

function writtenText(argument: ts.Expression): string | null {
  const pending = [argument];
  for (let step = 0; step < CONCATENATION_LIMIT; step++) {
    const next = pending.pop();
    if (next === undefined) return null;
    const node = unwrap(next);
    const text = literalHead(node);
    if (text !== null) return text;
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.PlusToken
    )
      pending.push(node.right, node.left);
  }
  return null;
}

function executableText(
  argument: ts.Expression,
  value: Value | null
): string | null {
  const written = writtenText(argument);
  if (written !== null) return written;
  return literalsOf(value)?.find(looksLikeSql) ?? null;
}

function stringExecution(node: ts.CallExpression, scope: Scope): SqlIssue[] {
  const name = methodName(node);
  const [argument] = node.arguments;
  if (name === null || argument === undefined || !EXEC_METHODS.has(name))
    return [];
  const text = executableText(argument, resolveValue(argument, scope));
  if (text === null || !looksLikeSql(text)) return [];
  return [
    issueAt(argument, {
      rule: 'sql-untracked-exec',
      detail: `${name}() received a string. Pass a sql tagged template so the statement is parameterized and checked.`,
    }),
  ];
}

function isFixtureDdl(node: ts.CallExpression, scope: Scope): boolean {
  const [argument] = node.arguments;
  if (argument === undefined) return false;
  const literals = literalsOf(resolveValue(argument, scope));
  const text = literals?.length === 1 ? literals[0]?.trim() : undefined;
  return text !== undefined && FIXTURE_DDL.test(text);
}

function engineOnlyCall(node: ts.CallExpression, scope: Scope): SqlIssue[] {
  const name = builtinOf(node.expression, scope.env);
  if (name !== 'raw' && name !== 'unsafe') return [];
  if (
    name === 'raw' &&
    isFixtureSqlPath(scope.path) &&
    isFixtureDdl(node, scope)
  )
    return [];
  return [
    issueAt(node, {
      rule: name === 'raw' ? 'sql-raw' : 'sql-unsafe',
      detail: `${name}() is engine-only. Use ident() or idents() for names and the sql tag for statements.`,
    }),
  ];
}

function unsafeMethod(node: ts.CallExpression): SqlIssue[] {
  if (methodName(node) !== 'unsafe') return [];
  return [
    issueAt(node, {
      rule: 'sql-unsafe',
      detail:
        'calls unsafe SQL. Use the sql tag, or move this driver call into an engine-boundary file.',
    }),
  ];
}

function plainTagCall(node: ts.CallExpression, scope: Scope): SqlIssue[] {
  if (builtinOf(node.expression, scope.env) !== 'sql') return [];
  if (isFixtureSqlPath(scope.path) || SQL_REHYDRATE.has(scope.path)) return [];
  return [
    issueAt(node, {
      rule: 'sql-constructor',
      detail:
        'calls sql() as a function, which skips analysis. Write a sql tagged template.',
    }),
  ];
}

export function callIssues(node: ts.Node, scope: Scope): SqlIssue[] {
  if (
    ts.isNewExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'Sql' &&
    !SQL_REHYDRATE.has(scope.path)
  )
    return [
      issueAt(node, {
        rule: 'sql-constructor',
        detail:
          'constructs Sql directly. Use the sql tag so interpolation stays parameterized.',
      }),
    ];
  if (!ts.isCallExpression(node) || scope.engine) return [];
  return [
    ...plainTagCall(node, scope),
    ...stringExecution(node, scope),
    ...unsafeMethod(node),
    ...engineOnlyCall(node, scope),
  ];
}

function shadows(node: ts.Node, local: string): boolean {
  if (!ts.isFunctionLike(node)) return false;
  return node.parameters.some(
    (parameter) =>
      ts.isIdentifier(parameter.name) && parameter.name.text === local
  );
}

function usesOf(source: ts.SourceFile, local: string): ts.Identifier[] {
  const found: ts.Identifier[] = [];
  const shadowed = new Set<ts.Node>();
  walkSyntax(source, (node) => {
    if (shadowed.has(node.parent) || shadows(node, local)) shadowed.add(node);
    if (shadowed.has(node) || !ts.isIdentifier(node)) return;
    if (node.text !== local) return;
    if (ts.isImportSpecifier(node.parent) && node.parent.name === node) return;
    found.push(node);
  });
  return found;
}

function fixtureImportAllowed(
  local: string,
  name: 'raw' | 'unsafe',
  scope: Scope,
  source: ts.SourceFile
): boolean {
  if (!isFixtureSqlPath(scope.path)) return false;
  const uses = usesOf(source, local);
  if (name === 'unsafe') return uses.length === 0;
  return (
    uses.length > 0 &&
    uses.every((use) => {
      const call = use.parent;
      return (
        ts.isCallExpression(call) &&
        call.expression === use &&
        isFixtureDdl(call, scope)
      );
    })
  );
}

function engineOnlyImports(
  statement: ts.ImportDeclaration,
  scope: Scope,
  source: ts.SourceFile
): SqlIssue[] {
  return importedNames(statement).flatMap(({ local, node }) => {
    const binding = scope.env.get(local);
    if (binding?.kind !== 'builtin') return [];
    const { name } = binding;
    if (name !== 'raw' && name !== 'unsafe') return [];
    if (!ts.isImportSpecifier(node)) return [];
    if (fixtureImportAllowed(local, name, scope, source)) return [];
    return [
      issueAt(node, {
        rule: name === 'raw' ? 'sql-raw' : 'sql-unsafe',
        detail: `imports ${name}(). Use ident(), idents(), join(), or bulk(). Engine SQL stays in an engine-boundary file.`,
      }),
    ];
  });
}

export function importIssues(facts: ModuleFacts, scope: Scope): SqlIssue[] {
  if (scope.engine) return [];
  return facts.source.statements.flatMap((statement) => {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier)
    )
      return [];
    const spec = statement.moduleSpecifier.text;
    const driver = DRIVERS.has(spec)
      ? [
          issueAt(statement, {
            rule: 'sql-direct-driver',
            detail: `imports ${spec}. Application SQL goes through SqlClient and the sql tag.`,
          }),
        ]
      : [];
    return [...driver, ...engineOnlyImports(statement, scope, facts.source)];
  });
}
