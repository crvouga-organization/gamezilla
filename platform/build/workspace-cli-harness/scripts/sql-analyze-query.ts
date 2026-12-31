import {
  checkDistinct,
  checkGroup,
  checkJoins,
  checkLimit,
  checkUnion,
} from './sql-analyze-check';
import {
  asArray,
  type Ctx,
  fromItems,
  identOf,
  isNode,
  type Node,
  type Rel,
  type Scope,
} from './sql-analyze-nodes';
import { makeSelect, makeWalk, stepWalk } from './sql-analyze-query-expr';
import type {
  KeyBox,
  KeysJoinWork,
  KeysRelsWork,
  KeysWork,
  OneBox,
  RelAfterWork,
  RelBox,
  RelsAfterWork,
  RelsWork,
  RelWork,
  SelectBodyWork,
  SelectCteWork,
  SelectKeysWork,
  SelectRelsWork,
  SelectWork,
  SeqWork,
  Work,
} from './sql-analyze-query-work';
import { syncRelation } from './sql-analyze-rel';
import { WALK_LIMIT, WALK_LIMIT_DETAIL } from './sql-analyze-report';
import {
  directKeys,
  projection,
  sameKey,
  selectAliases,
} from './sql-analyze-select';

function run(root: Work, ctx: Ctx): void {
  const stack: Work[] = [root];
  for (let steps = 0; steps < WALK_LIMIT; steps += 1) {
    if (stack.length === 0) return;
    const current = stack.pop();
    if (current === undefined) return;
    step(current, stack);
  }
  if (stack.length > 0) ctx.report.add('sql-unsupported', WALK_LIMIT_DETAIL);
}

function step(work: Work, stack: Work[]): void {
  if (stepSelect(work, stack)) return;
  if (stepRelation(work, stack)) return;
  if (stepKey(work, stack)) return;
  stepTail(work, stack);
}

function stepSelect(work: Work, stack: Work[]): boolean {
  if (work.op === 'select') {
    openSelect(work, stack);
    return true;
  }
  if (work.op === 'select-cte') {
    openSelectCte(work, stack);
    return true;
  }
  if (work.op === 'select-keys') {
    storeSelectCte(work, stack);
    return true;
  }
  if (work.op === 'select-body') {
    openSelectBody(work, stack);
    return true;
  }
  if (work.op === 'select-rels') {
    finishSelect(work, stack);
    return true;
  }
  return false;
}

function stepRelation(work: Work, stack: Work[]): boolean {
  if (work.op === 'rels') {
    openRelItem(work, stack);
    return true;
  }
  if (work.op === 'rels-after') {
    keepRel(work, stack);
    return true;
  }
  if (work.op === 'rel') {
    openRel(work, stack);
    return true;
  }
  if (work.op === 'rel-after') {
    finishSubquery(work);
    return true;
  }
  return false;
}

function stepKey(work: Work, stack: Work[]): boolean {
  if (work.op === 'keys') {
    openKeys(work, stack);
    return true;
  }
  if (work.op === 'keys-rels') {
    openRightKeys(work, stack);
    return true;
  }
  if (work.op === 'keys-join') {
    joinKeys(work);
    return true;
  }
  return false;
}

function stepTail(work: Work, stack: Work[]): void {
  if (work.op === 'walk') {
    stepWalk(work, stack);
    return;
  }
  if (work.op === 'seq') stepSeq(work, stack);
}

function openSelect(work: SelectWork, stack: Work[]): void {
  const found = nextCte(work.select, work.cteIndex);
  if (found === null) {
    stack.push(selectBody(work));
    return;
  }
  const inner: RelBox = {};
  const nested: Ctx = { ...work.ctx, ctes: work.ctes };
  stack.push(selectCte(work, found, nested, inner));
  stack.push(
    makeSelect({
      select: found.stmt,
      ctx: nested,
      outer: work.outer,
      chainRoot: true,
      box: inner,
    })
  );
}

function selectBody(work: SelectWork): SelectBodyWork {
  return {
    op: 'select-body',
    select: work.select,
    ctx: { ...work.ctx, ctes: work.ctes },
    outer: work.outer,
    chainRoot: work.chainRoot,
    box: work.box,
  };
}

type CteFound = {
  readonly index: number;
  readonly stmt: Node;
  readonly name: string;
};

function selectCte(
  work: SelectWork,
  found: CteFound,
  nested: Ctx,
  inner: RelBox
): SelectCteWork {
  return {
    op: 'select-cte',
    select: work.select,
    ctx: work.ctx,
    outer: work.outer,
    chainRoot: work.chainRoot,
    box: work.box,
    ctes: work.ctes,
    cteIndex: found.index,
    stmt: found.stmt,
    name: found.name,
    nested,
    inner,
  };
}

function nextCte(select: Node, from: number): CteFound | null {
  const entries = asArray(select.with);
  for (let index = from; index < entries.length; index += 1) {
    const found = cteAt(entries[index]);
    if (found === null) continue;
    return { index, stmt: found.stmt, name: found.name };
  }
  return null;
}

function cteAt(entry: unknown): { stmt: Node; name: string } | null {
  if (!isNode(entry) || !isNode(entry.stmt)) return null;
  const name = identOf(entry.name);
  if (name === null) return null;
  return { stmt: entry.stmt, name };
}

function openSelectCte(work: SelectCteWork, stack: Work[]): void {
  const relations = work.inner.rels ?? [];
  const keys: KeyBox = {};
  stack.push(selectKeys(work, relations, keys));
  stack.push({
    op: 'keys',
    select: work.stmt,
    relations,
    ctx: { ...work.nested, ctes: work.inner.ctes ?? work.nested.ctes },
    outer: work.outer,
    box: keys,
  });
}

function selectKeys(
  work: SelectCteWork,
  relations: readonly Rel[],
  keys: KeyBox
): SelectKeysWork {
  return {
    op: 'select-keys',
    select: work.select,
    ctx: work.ctx,
    outer: work.outer,
    chainRoot: work.chainRoot,
    box: work.box,
    ctes: work.ctes,
    cteIndex: work.cteIndex,
    stmt: work.stmt,
    name: work.name,
    relations,
    keys,
  };
}

function storeSelectCte(work: SelectKeysWork, stack: Work[]): void {
  work.ctes.set(work.name, {
    columns: projection(work.stmt, work.relations),
    uniqueKeys: work.keys.keys ?? [],
  });
  stack.push({
    op: 'select',
    select: work.select,
    ctx: work.ctx,
    outer: work.outer,
    chainRoot: work.chainRoot,
    box: work.box,
    ctes: work.ctes,
    cteIndex: work.cteIndex + 1,
  });
}

function openSelectBody(work: SelectBodyWork, stack: Work[]): void {
  const rels: RelBox = {};
  stack.push({
    op: 'select-rels',
    select: work.select,
    ctx: work.ctx,
    outer: work.outer,
    chainRoot: work.chainRoot,
    box: work.box,
    rels,
  });
  stack.push({
    op: 'rels',
    items: fromItems(work.select.from),
    index: 0,
    ctx: work.ctx,
    outer: work.outer,
    acc: [],
    box: rels,
  });
}

function finishSelect(work: SelectRelsWork, stack: Work[]): void {
  const relations = work.rels.rels ?? [];
  checkSelect(work, relations);
  work.box.rels = relations;
  work.box.ctes = work.ctx.ctes;
  stack.push({ op: 'seq', items: selectJobs(work, relations), index: 0 });
}

function checkSelect(work: SelectRelsWork, relations: readonly Rel[]): void {
  checkJoins(work.select, work.ctx);
  checkLimit(work.select, relations, work.ctx);
  checkDistinct(work.select, relations, work.ctx);
  checkGroup(work.select, work.ctx);
  if (work.chainRoot) checkUnion(work.select, relations, work.ctx);
}

function selectJobs(work: SelectRelsWork, relations: readonly Rel[]): Work[] {
  const scope: Scope = { local: relations, outer: work.outer };
  const ordered: Scope = { ...scope, aliases: selectAliases(work.select) };
  const jobs: Work[] = [
    makeWalk(work.select.columns, scope, work.ctx),
    makeWalk(work.select.where, scope, work.ctx),
    makeWalk(work.select.groupby, scope, work.ctx),
    makeWalk(work.select.having, scope, work.ctx),
    makeWalk(work.select.orderby, ordered, work.ctx),
  ];
  pushOnWalks(jobs, work.select, scope, work.ctx);
  pushNext(jobs, work);
  return jobs;
}

function pushOnWalks(jobs: Work[], select: Node, scope: Scope, ctx: Ctx): void {
  for (const item of fromItems(select.from))
    jobs.push(makeWalk(item.on, scope, ctx));
}

function pushNext(jobs: Work[], work: SelectRelsWork): void {
  if (!isNode(work.select._next)) return;
  const box: RelBox = {};
  jobs.push(
    makeSelect({
      select: work.select._next,
      ctx: work.ctx,
      outer: work.outer,
      chainRoot: false,
      box,
    })
  );
}

function openRelItem(work: RelsWork, stack: Work[]): void {
  const item = work.items[work.index];
  if (item === undefined) {
    work.box.rels = work.acc;
    return;
  }
  const one: OneBox = {};
  stack.push(relsAfter(work, one));
  stack.push({ op: 'rel', item, ctx: work.ctx, outer: work.outer, one });
}

function relsAfter(work: RelsWork, one: OneBox): RelsAfterWork {
  return {
    op: 'rels-after',
    items: work.items,
    index: work.index,
    ctx: work.ctx,
    outer: work.outer,
    acc: work.acc,
    box: work.box,
    one,
  };
}

function keepRel(work: RelsAfterWork, stack: Work[]): void {
  if (work.one.rel !== undefined) work.acc.push(work.one.rel);
  stack.push({
    op: 'rels',
    items: work.items,
    index: work.index + 1,
    ctx: work.ctx,
    outer: work.outer,
    acc: work.acc,
    box: work.box,
  });
}

function openRel(work: RelWork, stack: Work[]): void {
  const synced = syncRelation(work.item, work.ctx);
  if (synced.kind === 'ready') {
    work.one.rel = synced.rel;
    return;
  }
  const inner: RelBox = {};
  stack.push({
    op: 'rel-after',
    select: synced.select,
    alias: synced.alias,
    inner,
    one: work.one,
  });
  stack.push(
    makeSelect({
      select: synced.select,
      ctx: work.ctx,
      outer: work.outer,
      chainRoot: true,
      box: inner,
    })
  );
}

function finishSubquery(work: RelAfterWork): void {
  work.one.rel = {
    alias: work.alias,
    columns: projection(work.select, work.inner.rels ?? []),
    retired: new Set(),
    uniqueKeys: [],
  };
}

function openKeys(work: KeysWork, stack: Work[]): void {
  const own = directKeys(work.select, work.relations);
  const next = unionNext(work.select);
  if (next === null) {
    work.box.keys = own;
    return;
  }
  const rels: RelBox = {};
  stack.push({
    op: 'keys-rels',
    select: next,
    own,
    ctx: work.ctx,
    outer: work.outer,
    box: work.box,
    rels,
  });
  stack.push({
    op: 'rels',
    items: fromItems(next.from),
    index: 0,
    ctx: work.ctx,
    outer: work.outer,
    acc: [],
    box: rels,
  });
}

function unionNext(select: Node): Node | null {
  if (!isNode(select._next)) return null;
  if (String(select.set_op).toLowerCase() !== 'union') return null;
  return select._next;
}

function openRightKeys(work: KeysRelsWork, stack: Work[]): void {
  const right: KeyBox = {};
  stack.push({ op: 'keys-join', own: work.own, right, box: work.box });
  stack.push({
    op: 'keys',
    select: work.select,
    relations: work.rels.rels ?? [],
    ctx: work.ctx,
    outer: work.outer,
    box: right,
  });
}

function joinKeys(work: KeysJoinWork): void {
  const right = work.right.keys ?? [];
  work.box.keys = work.own.filter((key) =>
    right.some((other) => sameKey(key, other))
  );
}

function stepSeq(work: SeqWork, stack: Work[]): void {
  const item = work.items[work.index];
  if (item === undefined) return;
  stack.push({ op: 'seq', items: work.items, index: work.index + 1 });
  stack.push(item);
}

export function analyzeSelect(
  select: Node,
  ctx: Ctx,
  outer: readonly Rel[],
  chainRoot: boolean
): Rel[] {
  const box: RelBox = {};
  run(makeSelect({ select, ctx, outer, chainRoot, box }), ctx);
  return box.rels ?? [];
}

export function relationFromItem(
  item: Node,
  ctx: Ctx,
  outer: readonly Rel[]
): Rel | null {
  const one: OneBox = {};
  run({ op: 'rel', item, ctx, outer, one }, ctx);
  return one.rel ?? null;
}

export function walkExpr(value: unknown, scope: Scope, ctx: Ctx): void {
  run(makeWalk(value, scope, ctx), ctx);
}
