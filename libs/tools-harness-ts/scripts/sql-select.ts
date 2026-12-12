import {
  asArray,
  columnRef,
  expressionOf,
  fromItems,
  identOf,
} from './sql-ast';
import {
  checkDistinct,
  checkGroup,
  checkJoins,
  checkUnion,
} from './sql-checks';
import { chainOf, subqueryOf } from './sql-clauses';
import { walkExpressions } from './sql-expressions';
import { checkCompoundLimit, checkLimit } from './sql-limit';
import { drive } from './sql-machine';
import { isNode, type Node } from './sql-parse';
import {
  aliasOf,
  type CteShape,
  type Ctx,
  derivedRel,
  projectedKeys,
  projection,
  type Rel,
  tableRel,
} from './sql-relations';

const SELECT_LIMIT = 10_000;

export type SelectRequest = {
  readonly select: Node;
  readonly ctx: Ctx;
  readonly outer: readonly Rel[];
  readonly position: 'root' | 'branch' | 'last';
};

type Analysis = Generator<SelectRequest, Rel[], Rel[]>;

function* commonTables(
  request: SelectRequest
): Generator<SelectRequest, Ctx, Rel[]> {
  const { select, ctx, outer } = request;
  const ctes = new Map<string, CteShape>(ctx.ctes);
  const local = { ...ctx, ctes };
  for (const entry of asArray(select['with'])) {
    if (!isNode(entry)) continue;
    const stmt = subqueryOf(entry['stmt']);
    const name = identOf(entry['name']);
    if (stmt === null || name === null) continue;
    const inner = yield { select: stmt, ctx: local, outer, position: 'root' };
    ctes.set(name, {
      columns: projection(stmt, inner),
      uniqueKeys: projectedKeys(stmt, inner),
    });
  }
  return local;
}

function* relationsFrom(
  request: SelectRequest,
  ctx: Ctx
): Generator<SelectRequest, Rel[], Rel[]> {
  const relations: Rel[] = [];
  for (const item of fromItems(request.select['from'])) {
    const stmt = subqueryOf(item['expr']);
    if (stmt === null) {
      relations.push(tableRel(item, ctx));
      continue;
    }
    const inner = yield {
      select: stmt,
      ctx,
      outer: request.outer,
      position: 'root',
    };
    relations.push(derivedRel(aliasOf(item), stmt, inner));
  }
  return relations;
}

function aliases(select: Node): ReadonlySet<string> {
  return new Set(
    asArray(select['columns']).flatMap((column) =>
      isNode(column) ? (aliasOf(column) ?? []) : []
    )
  );
}

function sourceOrdered(select: Node): unknown[] {
  const names = aliases(select);
  const named = (value: unknown) => {
    const ref = columnRef(value);
    return ref?.table === null && names.has(ref.name);
  };
  const groupby = select['groupby'];
  const grouped = isNode(groupby) ? groupby['columns'] : groupby;
  return [
    ...asArray(grouped).filter((item) => !named(item)),
    ...asArray(select['orderby']).filter((item) => !named(expressionOf(item))),
  ];
}

function clauses(select: Node): unknown[] {
  return [
    select['columns'],
    select['where'],
    select['having'],
    ...sourceOrdered(select),
    ...fromItems(select['from']).map((item) => item['on']),
  ];
}

function checkShape(
  request: SelectRequest,
  relations: readonly Rel[],
  ctx: Ctx
): void {
  const { select, position } = request;
  checkJoins(select, ctx);
  checkDistinct(select, relations, ctx);
  checkGroup(select, ctx);
  const chain = chainOf(select);
  if (position === 'root' && chain.length > 1) {
    checkUnion(select, relations, ctx);
    checkCompoundLimit(chain, ctx);
    return;
  }
  if (position !== 'last') checkLimit(select, relations, ctx);
}

function* analysis(request: SelectRequest): Analysis {
  const { select, outer, position } = request;
  const ctx = yield* commonTables(request);
  const relations = yield* relationsFrom(request, ctx);
  checkShape(request, relations, ctx);
  const scope = { local: relations, outer };
  const visible = [...relations, ...outer];
  for (const nested of walkExpressions(clauses(select), scope, ctx))
    yield { select: nested, ctx, outer: visible, position: 'root' };
  const branches = position === 'root' ? chainOf(select).slice(1) : [];
  for (const [index, branch] of branches.entries())
    yield {
      select: branch,
      ctx,
      outer,
      position: index === branches.length - 1 ? 'last' : 'branch',
    };
  return relations;
}

export function analyzeSelect(
  select: Node,
  ctx: Ctx,
  outer: readonly Rel[]
): void {
  drive<SelectRequest, Rel[]>(
    { select, ctx, outer, position: 'root' },
    analysis,
    SELECT_LIMIT
  );
}
