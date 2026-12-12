import { boundedTreeWalk } from './bounded-walk';
import { isNode, type Node } from './sql-parse';

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function identOf(value: unknown): string | null {
  if (typeof value === 'string') return value.toLowerCase();
  if (!isNode(value)) return null;
  const expr = value['expr'];
  if (isNode(expr) && typeof expr['value'] === 'string')
    return expr['value'].toLowerCase();
  if (typeof value['value'] === 'string') return value['value'].toLowerCase();
  return null;
}

export type ColumnReference = {
  readonly table: string | null;
  readonly name: string;
};

export function columnRef(node: unknown): ColumnReference | null {
  if (!isNode(node) || node['type'] !== 'column_ref') return null;
  const name = identOf(node['column']);
  if (name === null) return null;
  return { table: identOf(node['table']), name };
}

export function functionName(node: Node): string | null {
  const name = node['name'];
  if (typeof name === 'string') return name.toLowerCase();
  if (!isNode(name)) return null;
  const parts = name['name'];
  if (!Array.isArray(parts) || parts.length === 0) return null;
  return identOf(parts.at(-1));
}

export function operatorOf(node: Node): string {
  return String(node['operator']).toUpperCase();
}

export function isBinary(value: unknown): value is Node {
  return isNode(value) && value['type'] === 'binary_expr';
}

export function walkNodes(
  value: unknown,
  visit: (node: Node) => void,
  children: (node: Node) => readonly unknown[] = Object.values
): void {
  boundedTreeWalk<unknown>(
    [value],
    (item) => {
      const found = Array.isArray(item)
        ? item
        : isNode(item)
          ? children(item)
          : [];
      return found.filter((child) => child !== undefined);
    },
    (item) => {
      if (isNode(item)) visit(item);
    }
  );
}

export function expressionOf(column: unknown): unknown {
  return isNode(column) && isNode(column['expr']) ? column['expr'] : column;
}

export function fromItems(value: unknown): Node[] {
  return asArray(value).filter(isNode);
}
