import { asArray, columnRef, expressionOf } from './sql-ast';
import { hasLimit, isStar } from './sql-clauses';
import { determination, determinedOutput } from './sql-determination';
import { isNode, type Node } from './sql-parse';
import {
  type Ctx,
  outputNames,
  type Rel,
  sameBase,
  singleRowShape,
} from './sql-relations';

const UNORDERED =
  'LIMIT without a total order can return a different row on each engine. Fix: ORDER BY the primary key, usually id, or equality-match every column of a unique key.';
const UNTIED =
  'LIMIT is not tied to a unique key, so the chosen rows are not stable. Fix: ORDER BY id, or filter with equality on every column of a unique index.';

function stable(select: Node, relations: readonly Rel[]): boolean {
  if (singleRowShape(select)) return true;
  const found = determination(select, relations);
  if (relations.every((relation) => found.relations.has(relation.alias)))
    return true;
  const columns = asArray(select['columns']);
  return columns.every(
    (column) => !isStar(column) && determinedOutput(column, found, relations)
  );
}

export function checkLimit(
  select: Node,
  relations: readonly Rel[],
  ctx: Ctx
): void {
  if (ctx.engine || !hasLimit(select)) return;
  if (ctx.fixture && relations.some((relation) => relation.columns === null))
    return;
  if (stable(select, relations)) return;
  const unkeyed =
    relations.length === 0 ||
    relations.some((relation) => relation.uniqueKeys.length === 0);
  ctx.report.add('sql-unordered-limit', unkeyed ? UNORDERED : UNTIED);
}

function orderedNames(
  select: Node,
  names: readonly string[]
): ReadonlySet<string> {
  return new Set(
    asArray(select['orderby']).flatMap((item) => {
      const expr = expressionOf(item);
      const ref = columnRef(expr);
      if (ref !== null) return [ref.name];
      if (!isNode(expr) || expr['type'] !== 'number') return [];
      return names[Number(expr['value']) - 1] ?? [];
    })
  );
}

function sharedKeyOrdered(
  chain: readonly Node[],
  ordered: ReadonlySet<string>,
  ctx: Ctx
): boolean {
  const base = sameBase(chain);
  const table = base === null ? undefined : ctx.catalog.get(base.table);
  if (base === null || table === undefined) return false;
  const names = new Set(base.columns.split(','));
  return table.uniqueKeys.some((key) =>
    key.every((column) => names.has(column) && ordered.has(column))
  );
}

const LITERALS = new Set(['number', 'single_quote_string', 'null', 'bool']);

function literalRow(select: Node): string | null {
  const values = asArray(select['columns']).map((column) => {
    const expr = expressionOf(column);
    if (!isNode(expr) || !LITERALS.has(String(expr['type']))) return null;
    return JSON.stringify([expr['type'], expr['value']]);
  });
  return values.includes(null) ? null : values.join(',');
}

function identicalRows(chain: readonly Node[]): boolean {
  const rows = chain.map(literalRow);
  return rows.every((row) => row !== null && row === rows[0]);
}

export function checkCompoundLimit(chain: readonly Node[], ctx: Ctx): void {
  const [first] = chain;
  const last = chain.at(-1);
  if (ctx.engine || first === undefined || last === undefined) return;
  if (!hasLimit(last) || identicalRows(chain)) return;
  const names = outputNames(first);
  const ordered = orderedNames(last, names ?? []);
  if (names?.every((name) => ordered.has(name)) === true) return;
  if (sharedKeyOrdered(chain, ordered, ctx)) return;
  ctx.report.add('sql-unordered-limit', UNORDERED);
}
