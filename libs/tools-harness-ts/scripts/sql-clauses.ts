import { boundedTreeWalk } from './bounded-walk';
import { asArray, columnRef, expressionOf } from './sql-ast';
import { isNode, type Node } from './sql-parse';

export function tableName(item: Node): string | null {
  const table = item['table'];
  if (typeof table !== 'string') return null;
  const name = table.toLowerCase();
  const db = item['db'];
  if (typeof db === 'string' && db.toLowerCase() === 'public') return name;
  return name.startsWith('public.') ? name.slice('public.'.length) : name;
}

export function subqueryOf(expr: unknown): Node | null {
  if (!isNode(expr)) return null;
  if (expr['type'] === 'select') return expr;
  const wrapped = expr['ast'];
  return isNode(wrapped) && wrapped['type'] === 'select' ? wrapped : null;
}

export function chainOf(select: Node): Node[] {
  const chain: Node[] = [];
  boundedTreeWalk<Node>(
    [select],
    (node) => (isNode(node['_next']) ? [node['_next']] : []),
    (node) => chain.push(node)
  );
  return chain;
}

export function setOperator(select: Node): string {
  const operator = select['set_op'];
  return typeof operator === 'string' ? operator.toLowerCase() : '';
}

export function selectItemName(value: unknown): string | null {
  if (!isNode(value)) return null;
  const alias = value['as'];
  if (typeof alias === 'string' && alias !== '') return alias.toLowerCase();
  const ref = columnRef(expressionOf(value));
  if (ref !== null && ref.name !== '*') return ref.name;
  return null;
}

export function isStar(value: unknown): boolean {
  return columnRef(expressionOf(value))?.name === '*';
}

export function hasLimit(select: Node): boolean {
  const limit = select['limit'];
  return isNode(limit) && asArray(limit['value']).length > 0;
}

export function isDistinct(select: Node): boolean {
  const distinct = select['distinct'];
  return isNode(distinct) && distinct['type'] === 'DISTINCT';
}

export function joinKind(item: Node): string {
  const join = item['join'];
  return typeof join === 'string' ? join : '';
}
