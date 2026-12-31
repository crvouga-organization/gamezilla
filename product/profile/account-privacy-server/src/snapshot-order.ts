import { assert } from '@platform/assert-shared/singleton';

type Row = Readonly<Record<string, unknown>>;

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTable(value: unknown): value is readonly Row[] {
  if (!Array.isArray(value) || !value.every(isRow)) return false;
  const [first] = value;
  if (first === undefined) return false;
  const columns = Object.keys(first).join();
  return value.every((row) => Object.keys(row).join() === columns);
}

function sortKey(row: Row): string {
  const at = row['created_at'];
  return `${typeof at === 'string' ? at : ''}\u0000${JSON.stringify(row)}`;
}

function byKey(left: Row, right: Row): number {
  const leftKey = sortKey(left);
  const rightKey = sortKey(right);
  if (leftKey === rightKey) return 0;
  return leftKey < rightKey ? -1 : 1;
}

function orderTable(_name: string, value: unknown): unknown {
  return isTable(value) ? [...value].sort(byKey) : value;
}

export function inStableOrder(snapshot: unknown): unknown {
  const text = JSON.stringify(snapshot);
  const ordered: unknown =
    text === undefined ? snapshot : JSON.parse(text, orderTable);
  assert.ok(
    text === undefined || JSON.stringify(ordered).length === text.length,
    'ordering a snapshot keeps every row'
  );
  return ordered;
}
