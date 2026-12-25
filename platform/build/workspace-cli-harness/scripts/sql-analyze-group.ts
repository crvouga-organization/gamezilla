import {
  asArray,
  type Ctx,
  columnRef,
  FUNCTIONS,
  functionName,
  isNode,
  isNullish,
  isStar,
  type Node,
} from './sql-analyze-nodes';
import { WALK_LIMIT, WALK_LIMIT_DETAIL } from './sql-analyze-report';

const GROUP_BARE =
  'is not aggregated. Fix: wrap it in an aggregate or add it to GROUP BY.';
const GROUP_MISSING = 'is not in GROUP BY. Fix: add';
const GROUP_UNPROVEN =
  'GROUP BY could not be checked for every selected expression. Fix: select plain columns or aggregates, and list every bare column in GROUP BY.';

type GroupState = { aggregate: boolean; unproven: boolean; bare: string[] };

export function checkGroup(select: Node, ctx: Ctx): void {
  const grouped = groupNames(select.groupby);
  const state: GroupState = { aggregate: false, unproven: false, bare: [] };
  if (!inspectColumns(select, grouped, state)) {
    ctx.report.add('sql-unsupported', WALK_LIMIT_DETAIL);
    return;
  }
  if (grouped === null) {
    reportUngrouped(state, ctx);
    return;
  }
  reportGrouped(grouped, state, ctx);
}

function inspectColumns(
  select: Node,
  grouped: Set<string> | null,
  state: GroupState
): boolean {
  for (const column of asArray(select.columns)) {
    if (isStar(column) && grouped !== null) {
      state.unproven = true;
      continue;
    }
    if (!inspectSelectItem(column, false, state)) return false;
  }
  return true;
}

function reportUngrouped(state: GroupState, ctx: Ctx): void {
  if (!state.aggregate || state.bare.length === 0) return;
  const name = state.bare[0] ?? 'value';
  ctx.report.add('sql-group-by', `Selected column ${name} ${GROUP_BARE}`);
}

function reportGrouped(
  grouped: Set<string>,
  state: GroupState,
  ctx: Ctx
): void {
  for (const name of state.bare) {
    if (grouped.has(name)) continue;
    ctx.report.add(
      'sql-group-by',
      `Selected column ${name} ${GROUP_MISSING} ${name} to GROUP BY or wrap it in an aggregate. Functional dependency is not portable.`
    );
  }
  if (!state.unproven) return;
  ctx.report.add('sql-group-unproven', GROUP_UNPROVEN);
}

function groupNames(groupby: unknown): Set<string> | null {
  if (isNullish(groupby)) return null;
  const columns = groupColumns(groupby);
  const names = new Set<string>();
  for (const column of columns) {
    if (!isNode(column)) continue;
    const ref = columnRef(column);
    if (ref !== null) names.add(ref.name);
  }
  return names;
}

function groupColumns(groupby: unknown): unknown[] {
  if (isNode(groupby) && Array.isArray(groupby.columns)) return groupby.columns;
  return asArray(groupby);
}

type ItemFrame = { readonly value: unknown; readonly inAggregate: boolean };

function inspectSelectItem(
  value: unknown,
  inAggregate: boolean,
  state: GroupState
): boolean {
  const pending: ItemFrame[] = [{ value, inAggregate }];
  for (let steps = 0; steps < WALK_LIMIT; steps += 1) {
    if (pending.length === 0) return true;
    const frame = pending.pop();
    if (frame === undefined) return true;
    inspectFrame(frame, pending, state);
  }
  return pending.length === 0;
}

function inspectFrame(
  frame: ItemFrame,
  pending: ItemFrame[],
  state: GroupState
): void {
  if (Array.isArray(frame.value)) {
    pushFrames(pending, frame.value, frame.inAggregate);
    return;
  }
  if (!isNode(frame.value) || frame.value.type === 'select') return;
  inspectNode(frame.value, frame.inAggregate, pending, state);
}

function pushFrames(
  pending: ItemFrame[],
  values: readonly unknown[],
  inAggregate: boolean
): void {
  for (let index = values.length - 1; index >= 0; index -= 1)
    pending.push({ value: values[index], inAggregate });
}

function inspectNode(
  value: Node,
  inAggregate: boolean,
  pending: ItemFrame[],
  state: GroupState
): void {
  if (value.type === 'aggr_func') {
    state.aggregate = true;
    pending.push({ value: value.args, inAggregate: true });
    return;
  }
  if (noteBare(value, inAggregate, state)) return;
  if (selectLiteral(value)) return;
  if (descendKnown(value, inAggregate, pending)) return;
  if (descendExpr(value, inAggregate, pending)) return;
  if (value.type === 'function') state.unproven = true;
}

function noteBare(
  value: Node,
  inAggregate: boolean,
  state: GroupState
): boolean {
  const ref = columnRef(value);
  if (ref === null) return false;
  if (!inAggregate && ref.name !== '*') state.bare.push(ref.name);
  return true;
}

function selectLiteral(value: Node): boolean {
  return (
    value.type === 'number' ||
    value.type === 'single_quote_string' ||
    value.type === 'double_quote_string' ||
    value.type === 'null' ||
    value.type === 'bool' ||
    value.type === 'star'
  );
}

function descendKnown(
  value: Node,
  inAggregate: boolean,
  pending: ItemFrame[]
): boolean {
  const named = functionName(value);
  if (value.type !== 'function' || named === null || !FUNCTIONS.has(named))
    return false;
  pending.push({ value: value.args, inAggregate });
  return true;
}

function descendExpr(
  value: Node,
  inAggregate: boolean,
  pending: ItemFrame[]
): boolean {
  if (!wrappedExpr(value.type)) return false;
  const children = Object.values(value);
  pushFrames(pending, children, inAggregate);
  return true;
}

function wrappedExpr(type: unknown): boolean {
  return (
    type === 'expr' ||
    type === 'binary_expr' ||
    type === 'unary_expr' ||
    type === 'cast'
  );
}
