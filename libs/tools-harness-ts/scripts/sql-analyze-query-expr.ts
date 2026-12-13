import {
  checkBinary,
  checkFunction,
  resolveColumn,
} from './sql-analyze-columns';
import {
  type Ctx,
  columnRef,
  isNode,
  type Node,
  pushReverse,
  type Rel,
  type Scope,
} from './sql-analyze-nodes';
import type {
  RelBox,
  SelectWork,
  WalkWork,
  Work,
} from './sql-analyze-query-work';
import { WALK_LIMIT, WALK_LIMIT_DETAIL } from './sql-analyze-report';

type Visit =
  | { readonly kind: 'down' }
  | { readonly kind: 'stop' }
  | { readonly kind: 'nested'; readonly work: Work };

type SelectInput = {
  readonly select: Node;
  readonly ctx: Ctx;
  readonly outer: readonly Rel[];
  readonly chainRoot: boolean;
  readonly box: RelBox;
};

export function makeSelect(input: SelectInput): SelectWork {
  return {
    op: 'select',
    select: input.select,
    ctx: input.ctx,
    outer: input.outer,
    chainRoot: input.chainRoot,
    box: input.box,
    ctes: new Map(input.ctx.ctes),
    cteIndex: 0,
  };
}

export function makeWalk(value: unknown, scope: Scope, ctx: Ctx): WalkWork {
  return { op: 'walk', pending: [value], scope, ctx, steps: 0 };
}

export function stepWalk(work: WalkWork, stack: Work[]): void {
  if (work.pending.length === 0) return;
  if (work.steps >= WALK_LIMIT) {
    work.ctx.report.add('sql-unsupported', WALK_LIMIT_DETAIL);
    return;
  }
  const current = work.pending.pop();
  work.steps += 1;
  if (Array.isArray(current)) {
    pushReverse(work.pending, current);
    stack.push(work);
    return;
  }
  if (!isNode(current)) {
    stack.push(work);
    return;
  }
  const visit = visitSql(current, work.scope, work.ctx);
  if (visit.kind === 'down') pushReverse(work.pending, Object.values(current));
  stack.push(work);
  if (visit.kind === 'nested') stack.push(visit.work);
}

function visitSql(node: Node, scope: Scope, ctx: Ctx): Visit {
  const select = visitSelect(node, scope, ctx);
  if (select !== null) return select;
  const column = visitColumn(node, scope, ctx);
  if (column !== null) return column;
  if (node.type === 'binary_expr') checkBinary(node, scope, ctx);
  if (node.type === 'function' || node.type === 'aggr_func')
    checkFunction(node, ctx);
  return { kind: 'down' };
}

function visitSelect(node: Node, scope: Scope, ctx: Ctx): Visit | null {
  if (node.type !== 'select') return null;
  const box: RelBox = {};
  return {
    kind: 'nested',
    work: makeSelect({
      select: node,
      ctx,
      outer: [...scope.local, ...scope.outer],
      chainRoot: true,
      box,
    }),
  };
}

function visitColumn(node: Node, scope: Scope, ctx: Ctx): Visit | null {
  const ref = columnRef(node);
  if (ref === null) return null;
  resolveColumn(ref, scope, ctx);
  if (!isNode(node.value)) return { kind: 'stop' };
  return { kind: 'nested', work: makeWalk(node.value, scope, ctx) };
}
