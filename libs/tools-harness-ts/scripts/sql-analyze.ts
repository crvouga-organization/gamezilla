import {
  AGNOSTIC_SQL_BANS,
  NONDETERMINISTIC_SQL_BANS,
} from '@pkgs/sql-client-root-shared-ts/agnostic-sql';
import { asArray, fromItems, identOf } from './sql-ast';
import { isFixtureSqlPath } from './sql-boundary';
import type { SqlCatalog, SqlTable } from './sql-catalog';
import { resolveColumn } from './sql-columns';
import { walkExpressions } from './sql-expressions';
import { type LocalTables, mergedTable } from './sql-local-tables';
import { type Node, parseCached } from './sql-parse';
import { type Ctx, type Rel, tableRel } from './sql-relations';
import type { SqlStatement } from './sql-resolve';
import { analyzeSelect } from './sql-select';

export { resetSqlAnalysisCache, sqlParseCount } from './sql-parse';

export type SqlDiagnostic = {
  readonly path: string;
  readonly line: number;
  readonly rule: string;
  readonly detail: string;
};

const DIAGNOSTIC_LIMIT = 24;
const MUTATIONS = new Set(['insert', 'update', 'delete', 'replace']);

class Report {
  readonly items: SqlDiagnostic[] = [];
  private readonly seen = new Set<string>();

  constructor(private readonly statement: SqlStatement) {}

  add(rule: string, detail: string): void {
    if (this.items.length >= DIAGNOSTIC_LIMIT) return;
    const key = `${rule}\n${detail}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    const { path, line } = this.statement;
    this.items.push({ path, line, rule, detail });
  }
}

function snippet(sql: string): string {
  const text = sql.replace(/\s+/g, ' ').trim();
  return text.length > 140 ? `${text.slice(0, 140)}…` : text;
}

function dialectBans(sql: string, ctx: Ctx): void {
  if (ctx.engine) return;
  for (const ban of AGNOSTIC_SQL_BANS) {
    if (!ban.re.test(sql)) continue;
    ctx.report.add(
      'sql-engine-dialect',
      `${ban.kind} is not in the shared SQLite and Postgres subset. Fix: use the portable spelling, or move this statement into an engine-boundary file.`
    );
  }
  if (/\bon\s+conflict\s+do\b/i.test(sql) && !/\bon\s+conflict\s*\(/i.test(sql))
    ctx.report.add(
      'sql-unsupported',
      'ON CONFLICT without a column list infers a different target on SQLite and Postgres. Fix: write ON CONFLICT (id) or the real unique columns.'
    );
}

function textBans(sql: string, ctx: Ctx): void {
  if (/\b(?:from|join|into|update|table)\s+\?/i.test(sql)) {
    ctx.report.add(
      'sql-dynamic-ident',
      'A bound value stands where a table name belongs. Fix: interpolate ident() of a static name. Values cannot become identifiers.'
    );
  }
  for (const ban of NONDETERMINISTIC_SQL_BANS) {
    if (!ban.re.test(sql)) continue;
    ctx.report.add(
      'sql-nondeterministic',
      `${ban.kind} is not deterministic. Fix: pass the value from the application instead of asking the database for it.`
    );
  }
  dialectBans(sql, ctx);
}

function mutationItems(ast: Node): Node[] {
  if (ast['type'] === 'delete') return fromItems(ast['from']);
  return [...fromItems(ast['table']), ...fromItems(ast['from'])];
}

function mutationRelations(
  ast: Node,
  ctx: Ctx,
  insertAlias: string | null
): Rel[] {
  return mutationItems(ast).map((item) => {
    const relation = tableRel(item, ctx);
    return insertAlias === null
      ? relation
      : { ...relation, alias: insertAlias };
  });
}

function checkTargets(ast: Node, relations: readonly Rel[], ctx: Ctx): void {
  const [target] = relations;
  if (target === undefined) return;
  const scope = { local: [target], outer: [] };
  for (const column of asArray(ast['columns'])) {
    const name = identOf(column);
    if (name !== null) resolveColumn({ table: target.alias, name }, scope, ctx);
  }
}

function analyzeMutation(
  ast: Node,
  ctx: Ctx,
  insertAlias: string | null
): void {
  const relations = mutationRelations(ast, ctx, insertAlias);
  checkTargets(ast, relations, ctx);
  const scope = { local: relations, outer: [] };
  const clauses = [ast['set'], ast['values'], ast['where'], ast['returning']];
  for (const nested of walkExpressions(clauses, scope, ctx))
    analyzeSelect(nested, ctx, relations);
}

function analyzeAst(ast: Node, ctx: Ctx, insertAlias: string | null): void {
  const type = String(ast['type'] ?? '').toLowerCase();
  if (type === 'select') {
    analyzeSelect(ast, ctx, []);
    return;
  }
  if (MUTATIONS.has(type)) {
    analyzeMutation(ast, ctx, insertAlias);
    return;
  }
  if (ctx.engine) return;
  ctx.report.add(
    'sql-unsupported',
    `Statement type ${type === '' ? 'unknown' : type} is outside the portable subset. Fix: use SELECT, INSERT, UPDATE, or DELETE, or move this statement into an engine-boundary file.`
  );
}

function tablesFor(
  catalog: ReadonlyMap<string, SqlTable>,
  local: LocalTables | undefined
): ReadonlyMap<string, SqlTable> {
  if (local === undefined) return catalog;
  const tables = new Map(catalog);
  for (const [name, table] of local) {
    const known = tables.get(name);
    tables.set(name, known === undefined ? table : mergedTable(known, table));
  }
  return tables;
}

function analyzeStatement(
  statement: SqlStatement,
  catalog: ReadonlyMap<string, SqlTable>
): SqlDiagnostic[] {
  const report = new Report(statement);
  const ctx: Ctx = {
    catalog: tablesFor(catalog, statement.tables),
    ctes: new Map(),
    report,
    engine: statement.engine,
    fixture: isFixtureSqlPath(statement.path),
  };
  textBans(statement.sql, ctx);
  const { pg, pgError, insertAlias } = parseCached(
    statement.sql,
    statement.engine
  );
  if (pg === null) {
    report.add(
      'sql-parse',
      `PostgreSQL parser rejected this statement (${pgError ?? 'empty ast'}). Fix: rewrite it in the portable subset. Statement: ${snippet(statement.sql)}`
    );
    return report.items;
  }
  if (pg.length > 1) {
    report.add(
      'sql-multi-statement',
      'One sql template contains more than one statement. Fix: run each statement through its own sql tag.'
    );
  }
  for (const ast of pg) analyzeAst(ast, ctx, insertAlias);
  return report.items;
}

export function analyzeSqlStatements(
  statements: readonly SqlStatement[],
  catalog: SqlCatalog
): SqlDiagnostic[] {
  const tables = new Map(
    [...catalog.tables].map(([name, table]) => [name.toLowerCase(), table])
  );
  const unique = new Map<string, SqlDiagnostic>();
  for (const statement of statements) {
    for (const item of analyzeStatement(statement, tables)) {
      const key = `${item.path}:${String(item.line)}:${item.rule}:${item.detail}`;
      if (!unique.has(key)) unique.set(key, item);
    }
  }
  return [...unique.values()];
}
