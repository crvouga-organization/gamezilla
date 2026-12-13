import type { ColumnReference } from './sql-ast';
import type { Ctx, Rel, Scope } from './sql-relations';

type Status = 'ok' | 'missing' | 'ambiguous' | 'unproven' | 'retired';

function classify(name: string, relations: readonly Rel[]): Status {
  const known = relations.filter(
    (relation) => relation.columns?.has(name) === true
  );
  const unproven = relations.some((relation) => relation.columns === null);
  if (known.length > 1) return 'ambiguous';
  if (unproven) return 'unproven';
  if (known.length === 1) return 'ok';
  const retired = relations.some((relation) => relation.retired.has(name));
  return retired ? 'retired' : 'missing';
}

function resolveUnqualified(name: string, scope: Scope): Status {
  const local = classify(name, scope.local);
  if (local !== 'missing') return local;
  if (scope.local.length === 0) return classify(name, scope.outer);
  return classify(name, scope.outer) === 'ok' ? 'ok' : 'missing';
}

function lookupQualified(
  name: string,
  table: string,
  relations: readonly Rel[]
): Status {
  const relation = relations.find((item) => item.alias === table);
  if (relation === undefined) return 'missing';
  if (relation.columns === null) return 'unproven';
  if (relation.columns.has(name)) return 'ok';
  return relation.retired.has(name) ? 'retired' : 'missing';
}

const PROBLEMS: Readonly<
  Record<Exclude<Status, 'ok'>, (ref: ColumnReference) => [string, string]>
> = {
  retired: ({ name }) => [
    'sql-retired-column',
    `Column ${name} is retired. Fix: stop reading it. Tombstones stay in the schema so old rows still sync, but new SQL must not use them.`,
  ],
  ambiguous: ({ name }) => [
    'sql-ambiguous-column',
    `Column ${name} exists on more than one table in this FROM. Fix: qualify it with the table alias.`,
  ],
  unproven: ({ name }) => [
    'sql-unproven-column',
    `Column ${name} could not be resolved to one schema column. Fix: qualify it, or list explicit columns instead of SELECT *.`,
  ],
  missing: ({ table, name }) => [
    'sql-unknown-column',
    `Column ${table === null ? name : `${table}.${name}`} is not in the schema. Fix: use a column from defineTable, including id, created_at, updated_at, and deleted_at.`,
  ],
};

function checkStar(ref: ColumnReference, scope: Scope, ctx: Ctx): void {
  if (ref.table === null) return;
  const relations = [...scope.local, ...scope.outer];
  if (relations.some((relation) => relation.alias === ref.table)) return;
  ctx.report.add(
    'sql-unknown-column',
    `Alias ${ref.table} is not in FROM. Fix: use an alias that the FROM clause defines.`
  );
}

const MANAGED = new Set(['id', 'created_at', 'updated_at', 'deleted_at']);

function fromInterpolated(name: string, scope: Scope): boolean {
  const [only, ...rest] = scope.local;
  return rest.length === 0 && only?.interpolated === true && MANAGED.has(name);
}

function tolerated(
  status: Status,
  name: string,
  scope: Scope,
  ctx: Ctx
): boolean {
  if (status === 'unproven' && ctx.engine) return true;
  if (status === 'unproven' && fromInterpolated(name, scope)) return true;
  if (status !== 'unproven' && status !== 'missing') return false;
  if (!ctx.fixture) return false;
  return scope.local
    .concat(scope.outer)
    .some((relation) => relation.columns === null);
}

export function resolveColumn(
  ref: ColumnReference,
  scope: Scope,
  ctx: Ctx
): void {
  if (ref.name === '*') {
    checkStar(ref, scope, ctx);
    return;
  }
  const status =
    ref.table === null
      ? resolveUnqualified(ref.name, scope)
      : lookupQualified(ref.name, ref.table, [...scope.local, ...scope.outer]);
  if (status === 'ok' || tolerated(status, ref.name, scope, ctx)) return;
  ctx.report.add(...PROBLEMS[status](ref));
}

export function columnType(
  ref: ColumnReference | null,
  scope: Scope
): string | null {
  if (ref === null || ref.name === '*') return null;
  const relations = [...scope.local, ...scope.outer];
  if (ref.table !== null) {
    const relation = relations.find((item) => item.alias === ref.table);
    return relation?.columns?.get(ref.name) ?? null;
  }
  const types = relations.flatMap(
    (relation) => relation.columns?.get(ref.name) ?? []
  );
  return types.length === 1 ? (types[0] ?? null) : null;
}
