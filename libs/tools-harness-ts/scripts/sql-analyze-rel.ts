import {
  asArray,
  type Ctx,
  functionName,
  isNode,
  isStar,
  type Node,
  type Rel,
} from './sql-analyze-nodes';
import { selectItemName } from './sql-analyze-select';
import {
  itemAlias,
  lowerKeys,
  retiredNames,
  tableColumns,
  tableName,
  unionTables,
} from './sql-analyze-tables';
import type { SqlTable } from './sql-catalog';

export type SyncRel =
  | { readonly kind: 'ready'; readonly rel: Rel }
  | {
      readonly kind: 'subquery';
      readonly select: Node;
      readonly alias: string;
    };

export function syncRelation(item: Node, ctx: Ctx): SyncRel {
  const alias = itemAlias(item);
  if (isNode(item.expr) && item.expr.type === 'select') {
    return {
      kind: 'subquery',
      select: item.expr,
      alias: alias ?? 'subquery',
    };
  }
  return { kind: 'ready', rel: tableRelation(item, alias, ctx) };
}

function tableRelation(item: Node, alias: string | null, ctx: Ctx): Rel {
  const projected = projectedSubquery(item, alias);
  if (projected !== null) return projected;
  if (boundJsonEach(item.expr)) {
    return {
      alias: alias ?? 'json_each',
      columns: JSON_EACH_COLUMNS,
      retired: new Set(),
      uniqueKeys: [],
    };
  }
  if (parameterFrom(item)) return opaqueRel(alias, 'source', true);
  const table = tableName(item);
  if (table === null) return opaqueRel(alias, 'source', false);
  return namedRelation(table, alias, ctx);
}

const JSON_EACH_COLUMNS = new Map([
  ['key', 'unknown'],
  ['value', 'unknown'],
  ['type', 'text'],
  ['atom', 'unknown'],
  ['id', 'integer'],
  ['parent', 'integer'],
  ['fullkey', 'text'],
  ['path', 'text'],
]);

function boundJsonEach(expr: unknown): boolean {
  if (
    !isNode(expr) ||
    expr.type !== 'function' ||
    functionName(expr) !== 'json_each'
  )
    return false;
  if (isNode(expr.name) && expr.name['schema']) return false;
  const args = isNode(expr.args) ? asArray(expr.args.value) : [];
  return (
    (args.length === 1 || args.length === 2) &&
    args.every((arg) => isNode(arg) && arg.type === 'var')
  );
}

function namedRelation(table: string, alias: string | null, ctx: Ctx): Rel {
  const cte = ctx.ctes.get(table);
  if (cte !== undefined) {
    return {
      alias: alias ?? table,
      columns: cte.columns,
      retired: new Set(),
      uniqueKeys: cte.uniqueKeys,
    };
  }
  if (ctx.fixture && ctx.localTables.has(table))
    return opaqueRel(alias, table, false);
  return schemaRelation(table, alias, ctx);
}

function schemaRelation(table: string, alias: string | null, ctx: Ctx): Rel {
  const defined = ctx.fixture ? ctx.localDefined.get(table) : undefined;
  const known = ctx.catalog.get(table);
  if (defined !== undefined) return definedRel(table, alias, defined, known);
  if (known === undefined) return unknownTable(table, alias, ctx);
  return catalogRel(table, alias, known);
}

function definedRel(
  table: string,
  alias: string | null,
  defined: SqlTable,
  known: SqlTable | undefined
): Rel {
  const visible = known === undefined ? defined : unionTables(defined, known);
  return {
    alias: alias ?? table,
    columns: tableColumns(visible),
    retired: retiredNames(visible),
    uniqueKeys: lowerKeys(visible.uniqueKeys),
  };
}

function unknownTable(table: string, alias: string | null, ctx: Ctx): Rel {
  if (!ctx.engine && !ctx.fixture) {
    ctx.report.add(
      'sql-unknown-table',
      `Table ${table} is not in the authoritative schema. Fix: use a defineTable name, or add the table to the schema before querying it.`
    );
  }
  return opaqueRel(alias, table, false);
}

function catalogRel(table: string, alias: string | null, known: SqlTable): Rel {
  return {
    alias: alias ?? table,
    columns: tableColumns(known),
    retired: retiredNames(known),
    uniqueKeys: lowerKeys(known.uniqueKeys),
  };
}

function parameterFrom(item: Node): boolean {
  if (!isNode(item.expr) || item.expr.type !== 'tables') return false;
  const inner = asArray(item.expr.expr)[0];
  return isNode(inner) && inner.type === 'var';
}

function projectedSubquery(item: Node, alias: string | null): Rel | null {
  const select = nestedSelect(item);
  if (select === null) return null;
  const columns = listedColumns(select);
  if (columns === null) return null;
  return {
    alias: alias ?? 'subquery',
    columns,
    retired: new Set(),
    uniqueKeys: [],
  };
}

function nestedSelect(item: Node): Node | null {
  if (!isNode(item.expr)) return null;
  if (item.expr.type === 'select') return item.expr;
  if (isNode(item.expr.ast) && item.expr.ast.type === 'select')
    return item.expr.ast;
  return null;
}

function listedColumns(select: Node): Map<string, string> | null {
  if (typeof select.set_op === 'string' && select.set_op !== '') return null;
  return columnMap(asArray(select.columns));
}

function columnMap(columns: readonly unknown[]): Map<string, string> | null {
  if (columns.length === 0) return null;
  const projected = new Map<string, string>();
  for (const column of columns) {
    const name = outputName(column);
    if (name === null) return null;
    projected.set(name, 'unknown');
  }
  return projected;
}

function outputName(column: unknown): string | null {
  if (isStar(column)) return null;
  return selectItemName(column);
}

function opaqueRel(
  alias: string | null,
  fallback: string,
  parameter: boolean
): Rel {
  return {
    alias: alias ?? fallback,
    columns: null,
    retired: new Set(),
    uniqueKeys: [],
    parameter,
  };
}
