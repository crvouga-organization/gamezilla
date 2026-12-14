import { checkColumnName } from './sql-analyze-columns';
import {
  type Ctx,
  fromItems,
  identOf,
  type Node,
  type Rel,
} from './sql-analyze-nodes';
import {
  engineParseGap,
  parseCached,
  resetSqlAnalysisCache,
  snippet,
  sqlParseCount,
  textBans,
} from './sql-analyze-parse';
import { analyzeSelect, relationFromItem, walkExpr } from './sql-analyze-query';
import { Report, type SqlDiagnostic } from './sql-analyze-report';
import { isFixtureSqlPath } from './sql-boundary';
import type { SqlCatalog, SqlTable } from './sql-catalog';
import type { SqlStatement } from './sql-resolve';

export const SQL_ANALYZER_VERSION = '2';

export type { SqlDiagnostic };
export { resetSqlAnalysisCache, sqlParseCount };

const NO_LOCAL_TABLES: ReadonlySet<string> = new Set();
const NO_LOCAL_DEFINED: ReadonlyMap<string, SqlTable> = new Map();

export function analyzeSqlStatements(
  statements: readonly SqlStatement[],
  catalog: SqlCatalog,
  createdByPath: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
  definedByPath: ReadonlyMap<string, ReadonlyMap<string, SqlTable>> = new Map()
): SqlDiagnostic[] {
  const tables = catalogIndex(catalog);
  const diagnostics: SqlDiagnostic[] = [];
  for (const statement of statements) {
    diagnostics.push(
      ...statementDiagnostics(statement, tables, createdByPath, definedByPath)
    );
  }
  return dedupeDiagnostics(diagnostics);
}

function statementDiagnostics(
  statement: SqlStatement,
  tables: ReadonlyMap<string, SqlTable>,
  createdByPath: ReadonlyMap<string, ReadonlySet<string>>,
  definedByPath: ReadonlyMap<string, ReadonlyMap<string, SqlTable>>
): SqlDiagnostic[] {
  const report = new Report(statement);
  const ctx = statementCtx({
    statement,
    tables,
    report,
    createdByPath,
    definedByPath,
  });
  textBans(statement.sql, ctx);
  const parsedSql = parseCached(statement.sql);
  if (rejectParse(statement, parsedSql, report)) return report.items;
  noteMulti(parsedSql.pg, report);
  for (const ast of parsedSql.pg ?? []) analyzeAst(ast, ctx);
  return report.items;
}

function statementCtx(input: {
  readonly statement: SqlStatement;
  readonly tables: ReadonlyMap<string, SqlTable>;
  readonly report: Report;
  readonly createdByPath: ReadonlyMap<string, ReadonlySet<string>>;
  readonly definedByPath: ReadonlyMap<string, ReadonlyMap<string, SqlTable>>;
}): Ctx {
  return {
    statement: input.statement,
    catalog: input.tables,
    ctes: new Map(),
    report: input.report,
    engine: input.statement.engine,
    fixture: isFixtureSqlPath(input.statement.path),
    localTables:
      input.createdByPath.get(input.statement.path) ?? NO_LOCAL_TABLES,
    localDefined:
      input.definedByPath.get(input.statement.path) ?? NO_LOCAL_DEFINED,
  };
}

function rejectParse(
  statement: SqlStatement,
  parsedSql: { readonly pg: Node[] | null; readonly pgError: string | null },
  report: Report
): boolean {
  if (parsedSql.pgError === null && parsedSql.pg !== null) return false;
  if (statement.engine && engineParseGap(statement.sql)) return true;
  report.add(
    'sql-parse',
    `PostgreSQL parser rejected this statement (${parsedSql.pgError ?? 'empty ast'}). Fix: rewrite it in the portable subset. Statement: ${snippet(statement.sql)}`
  );
  return true;
}

function noteMulti(pg: Node[] | null, report: Report): void {
  if (pg === null || pg.length <= 1) return;
  report.add(
    'sql-multi-statement',
    'One sql template contains more than one statement. Fix: run each statement through its own sql tag.'
  );
}

function catalogIndex(catalog: SqlCatalog): Map<string, SqlTable> {
  const tables = new Map<string, SqlTable>();
  for (const [name, table] of catalog.tables)
    tables.set(name.toLowerCase(), table);
  return tables;
}

function dedupeDiagnostics(items: readonly SqlDiagnostic[]): SqlDiagnostic[] {
  const seen = new Set<string>();
  const unique: SqlDiagnostic[] = [];
  for (const item of items) {
    const key = `${item.path}:${String(item.line)}:${item.rule}:${item.detail}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }
  return unique;
}

function analyzeAst(ast: Node, ctx: Ctx): void {
  const type = typeof ast.type === 'string' ? ast.type.toLowerCase() : '';
  if (type === 'select') {
    analyzeSelect(ast, ctx, [], true);
    return;
  }
  if (mutationType(type)) {
    analyzeMutation(ast, ctx);
    return;
  }
  if (ctx.engine) return;
  ctx.report.add(
    'sql-unsupported',
    `Statement type ${type === '' ? 'unknown' : type} is outside the portable subset. Fix: use SELECT, INSERT, UPDATE, or DELETE, or move this statement into an engine-boundary file.`
  );
}

function mutationType(type: string): boolean {
  return (
    type === 'insert' ||
    type === 'update' ||
    type === 'delete' ||
    type === 'replace'
  );
}

function analyzeMutation(ast: Node, ctx: Ctx): void {
  const relations = mutationRelations(ast, ctx);
  const scope = { local: relations, outer: emptyRels() };
  noteMutationColumns(ast, relations, ctx);
  walkExpr(ast.set, scope, ctx);
  walkExpr(ast.values, scope, ctx);
  walkExpr(ast.where, scope, ctx);
  walkExpr(ast.returning, scope, ctx);
}

function emptyRels(): Rel[] {
  return [];
}

function mutationRelations(ast: Node, ctx: Ctx): Rel[] {
  const relations: Rel[] = [];
  for (const item of [...fromItems(ast.table), ...fromItems(ast.from)]) {
    const relation = relationFromItem(item, ctx, emptyRels());
    if (relation !== null) relations.push(relation);
  }
  return relations;
}

function noteMutationColumns(
  ast: Node,
  relations: readonly Rel[],
  ctx: Ctx
): void {
  if (!Array.isArray(ast.columns)) return;
  const relation = relations[0];
  if (relation === undefined) return;
  for (const column of ast.columns) noteMutationColumn(column, relation, ctx);
}

function noteMutationColumn(column: unknown, relation: Rel, ctx: Ctx): void {
  const name = identOf(column);
  if (name === null) return;
  checkColumnName(relation, name, null, ctx);
}
