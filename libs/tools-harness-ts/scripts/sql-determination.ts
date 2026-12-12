import {
  asArray,
  type ColumnReference,
  columnRef,
  expressionOf,
  fromItems,
  isBinary,
  operatorOf,
  walkNodes,
} from './sql-ast';
import { joinKind, selectItemName, tableName } from './sql-clauses';
import { isNode, type Node } from './sql-parse';
import { aliasOf, isAggregate, type Rel } from './sql-relations';

export type Determination = {
  readonly columns: ReadonlySet<string>;
  readonly relations: ReadonlySet<string>;
};

type Edge = {
  readonly sources: readonly string[];
  readonly target: string;
};

function keyOf(
  ref: ColumnReference | null,
  relations: readonly Rel[]
): string | null {
  if (ref === null || ref.name === '*') return null;
  if (ref.table !== null)
    return relations.some((relation) => relation.alias === ref.table)
      ? `${ref.table}.${ref.name}`
      : null;
  const owners = relations.filter(
    (relation) => relation.columns?.has(ref.name) === true
  );
  const [owner] = owners;
  return owners.length === 1 && owner !== undefined
    ? `${owner.alias}.${ref.name}`
    : null;
}

function correlated(ref: ColumnReference, relations: readonly Rel[]): boolean {
  if (ref.table !== null)
    return relations.every((relation) => relation.alias !== ref.table);
  return relations.every(
    (relation) => relation.columns?.has(ref.name) === false
  );
}

function sourcesOf(
  expr: unknown,
  relations: readonly Rel[]
): readonly string[] | null {
  const sources: string[] = [];
  let opaque = false;
  walkNodes(expr, (node) => {
    const ref = columnRef(node);
    const key = ref === null ? null : keyOf(ref, relations);
    if (key !== null) sources.push(key);
    else if (ref !== null && !correlated(ref, relations)) opaque = true;
    if (node['type'] === 'select' || node['ast'] !== undefined) opaque = true;
    if (isAggregate(node) || node['over'] != null) opaque = true;
  });
  return opaque ? null : sources;
}

function conjuncts(expr: unknown): Node[] {
  const found: Node[] = [];
  walkNodes(
    expr,
    (node) => {
      if (isBinary(node) && operatorOf(node) !== 'AND') found.push(node);
    },
    (node) =>
      isBinary(node) && operatorOf(node) === 'AND'
        ? [node['left'], node['right']]
        : []
  );
  return found;
}

type Predicate = {
  readonly node: Node;
  readonly only: string | null;
};

function bound(
  predicate: Predicate,
  relations: readonly Rel[]
): readonly Edge[] {
  const { node, only } = predicate;
  const operator = operatorOf(node);
  const right = node['right'];
  const isNull = operator === 'IS' && isNode(right) && right['type'] === 'null';
  if (operator !== '=' && !isNull) return [];
  const sides = [node['left'], right];
  return sides.flatMap((side, index) => {
    const target = keyOf(columnRef(side), relations);
    if (target === null) return [];
    if (only !== null && !target.startsWith(`${only}.`)) return [];
    const sources = sourcesOf(sides[1 - index], relations);
    return sources === null ? [] : [{ sources, target }];
  });
}

function joinedAlias(item: Node): string | null {
  return aliasOf(item) ?? tableName(item);
}

function predicates(select: Node): Predicate[] {
  const where = conjuncts(select['where']).map((node) => ({
    node,
    only: null,
  }));
  const joins = fromItems(select['from']).flatMap((item) => {
    const only = /left/i.test(joinKind(item)) ? joinedAlias(item) : null;
    return conjuncts(item['on']).map((node) => ({ node, only }));
  });
  return [...where, ...joins];
}

function aliasedExpression(select: Node, name: string): unknown {
  const column = asArray(select['columns']).find(
    (item) =>
      isNode(item) && item['as'] != null && selectItemName(item) === name
  );
  return column === undefined ? null : expressionOf(column);
}

function orderedKeys(select: Node, relations: readonly Rel[]): string[] {
  return asArray(select['orderby']).flatMap((item) => {
    const ref = columnRef(expressionOf(item));
    if (ref === null) return [];
    const aliased =
      ref.table === null
        ? columnRef(aliasedExpression(select, ref.name))
        : null;
    return keyOf(aliased ?? ref, relations) ?? [];
  });
}

function keyed(relation: Rel, columns: ReadonlySet<string>): boolean {
  return (
    relation.single ||
    relation.uniqueKeys.some((key) =>
      key.every((column) => columns.has(`${relation.alias}.${column}`))
    )
  );
}

function known(key: string, found: Determination): boolean {
  return (
    found.columns.has(key) ||
    found.relations.has(key.slice(0, key.indexOf('.')))
  );
}

export function determination(
  select: Node,
  relations: readonly Rel[]
): Determination {
  const edges = predicates(select).flatMap((predicate) =>
    bound(predicate, relations)
  );
  const columns = new Set(orderedKeys(select, relations));
  const complete = new Set<string>();
  const found = { columns, relations: complete };
  const rounds = edges.length + relations.length + 1;
  for (let round = 0; round < rounds; round++) {
    for (const { sources, target } of edges)
      if (sources.every((source) => known(source, found))) columns.add(target);
    for (const relation of relations)
      if (keyed(relation, columns)) complete.add(relation.alias);
  }
  return found;
}

export function determinedOutput(
  column: unknown,
  found: Determination,
  relations: readonly Rel[]
): boolean {
  const sources = sourcesOf(expressionOf(column), relations);
  return sources?.every((source) => known(source, found)) === true;
}
