import ts from 'typescript';
import { stepCallJobs } from './sql-resolve-eval-call';
import { stepListJobs } from './sql-resolve-eval-list';
import type {
  Box,
  CollectJob,
  CondJob,
  EvalJob,
  Job,
  PropJob,
  SqlSpanJob,
  StaticJob,
} from './sql-resolve-job';
import { callJob, evalJob, freshBox } from './sql-resolve-job';
import type { Session } from './sql-resolve-session';
import { unwrap } from './sql-resolve-session';
import type { Binding, EvalScope, Resolved } from './sql-resolve-types';
import { IDENT_TEXT, STEP_LIMIT } from './sql-resolve-types';
import {
  fan,
  isParameter,
  limitBad,
  literalValues,
  tagKind,
} from './sql-resolve-value';

export function evalExpr(
  session: Session,
  expr: ts.Expression,
  scope: EvalScope
): Resolved | null {
  const box = freshBox();
  const hit = runJobs([evalJob(expr, scope, box)], session);
  if (hit) {
    session.inlineStack.clear();
    return limitBad();
  }
  return box.value === undefined ? null : box.value;
}

export function evalSqlTemplate(
  session: Session,
  template: ts.TemplateLiteral,
  scope: EvalScope
): Resolved | null {
  if (ts.isNoSubstitutionTemplateLiteral(template))
    return { kind: 'sqls', sqls: [template.text] };
  const box = freshBox();
  const job: SqlSpanJob = {
    op: 'sql-span',
    spans: template.templateSpans,
    index: 0,
    sqls: [template.head.text],
    scope,
    box,
    phase: 'ask',
    child: freshBox(),
  };
  if (runJobs([job], session)) return limitBad();
  return box.value === undefined ? null : box.value;
}

function runJobs(stack: Job[], session: Session): boolean {
  for (let steps = 0; steps < STEP_LIMIT; steps += 1) {
    if (stack.length === 0) return false;
    const job = stack.pop();
    if (job === undefined) return false;
    stepJob(job, stack, session);
  }
  return stack.length > 0;
}

function stepJob(job: Job, stack: Job[], session: Session): void {
  if (stepCore(job, stack)) return;
  if (stepCallJobs(job, stack, session)) return;
  if (stepListJobs(job, stack)) return;
  failJob(job);
}

function failJob(job: Job): void {
  if ('box' in job && job.box !== undefined && 'value' in job.box)
    job.box.value = null;
}

function stepCore(job: Job, stack: Job[]): boolean {
  if (job.op === 'eval') {
    stepEval(job, stack);
    return true;
  }
  if (job.op === 'static') {
    stepStatic(job, stack);
    return true;
  }
  if (job.op === 'prop') {
    stepProp(job);
    return true;
  }
  if (job.op === 'collect') {
    stepCollect(job, stack);
    return true;
  }
  if (job.op === 'cond') {
    stepCond(job, stack);
    return true;
  }
  if (job.op === 'sql-span') {
    stepSqlSpan(job, stack);
    return true;
  }
  return false;
}

function stepEval(job: EvalJob, stack: Job[]): void {
  const node = unwrap(job.expr);
  if (putLiteral(node, job.box)) return;
  if (pushStatic(node, job, stack)) return;
  if (pushProperty(node, job, stack)) return;
  if (putIdentifier(node, job)) return;
  if (pushCollect(node, job, stack)) return;
  if (pushCond(node, job, stack)) return;
  if (pushTagged(node, job, stack)) return;
  if (!ts.isCallExpression(node)) {
    job.box.value = null;
    return;
  }
  stack.push(callJob(node, job.scope, job.box));
}

function putLiteral(node: ts.Expression, box: Box): boolean {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    box.value = { kind: 'literal', value: node.text };
    return true;
  }
  if (!isValueKeyword(node)) return false;
  box.value = { kind: 'value' };
  return true;
}

function isValueKeyword(node: ts.Expression): boolean {
  return (
    ts.isNumericLiteral(node) ||
    node.kind === ts.SyntaxKind.TrueKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword ||
    node.kind === ts.SyntaxKind.NullKeyword
  );
}

function pushStatic(node: ts.Expression, job: EvalJob, stack: Job[]): boolean {
  if (!ts.isTemplateExpression(node)) return false;
  const next: StaticJob = {
    op: 'static',
    spans: node.templateSpans,
    index: 0,
    text: node.head.text,
    scope: job.scope,
    box: job.box,
    phase: 'ask',
    child: freshBox(),
  };
  stack.push(next);
  return true;
}

function stepStatic(job: StaticJob, stack: Job[]): void {
  if (job.phase === 'take') {
    takeStatic(job, stack);
    return;
  }
  const span = job.spans[job.index];
  if (span === undefined) {
    job.box.value = { kind: 'literal', value: job.text };
    return;
  }
  job.phase = 'take';
  job.child = freshBox();
  stack.push(job);
  stack.push(evalJob(span.expression, job.scope, job.child));
}

function takeStatic(job: StaticJob, stack: Job[]): void {
  const span = job.spans[job.index];
  const resolved = job.child.value;
  if (span === undefined || resolved === undefined || resolved === null) {
    job.box.value = { kind: 'value' };
    return;
  }
  if (resolved.kind !== 'literal') {
    job.box.value = { kind: 'value' };
    return;
  }
  job.text += resolved.value + span.literal.text;
  job.index += 1;
  job.phase = 'ask';
  stack.push(job);
}

function pushProperty(
  node: ts.Expression,
  job: EvalJob,
  stack: Job[]
): boolean {
  if (!ts.isPropertyAccessExpression(node) || node.name.text !== 'name')
    return false;
  const child = freshBox();
  const next: PropJob = { op: 'prop', child, box: job.box };
  stack.push(next);
  stack.push(evalJob(node.expression, job.scope, child));
  return true;
}

function stepProp(job: PropJob): void {
  job.box.value = propertyValue(job.child.value ?? null);
}

function propertyValue(object: Resolved | null): Resolved | null {
  if (object?.kind === 'table') return { kind: 'literal', value: object.name };
  if (object?.kind === 'literal' && identOk(object.value)) return object;
  if (object?.kind === 'literals' && object.values.every(identOk))
    return object;
  return null;
}

function identOk(value: string): boolean {
  return IDENT_TEXT.test(value);
}

function putIdentifier(node: ts.Expression, job: EvalJob): boolean {
  if (!ts.isIdentifier(node)) return false;
  const loop = job.scope.loops.get(node.text);
  if (loop !== undefined) {
    job.box.value = { kind: 'literals', values: loop };
    return true;
  }
  const binding = job.scope.env.get(node.text);
  job.box.value = binding === undefined ? null : bindingValue(binding);
  return true;
}

function bindingValue(binding: Binding): Resolved | null {
  if (binding.kind === 'text') return { kind: 'literal', value: binding.value };
  if (binding.kind === 'value') return { kind: 'value' };
  if (binding.kind === 'list')
    return { kind: 'literals', values: binding.values };
  if (binding.kind === 'table') return { kind: 'table', name: binding.name };
  if (binding.kind === 'tables')
    return { kind: 'tables', names: binding.names };
  if (binding.kind === 'fragment') return { kind: 'sqls', sqls: [binding.sql] };
  if (binding.kind === 'empty') return { kind: 'sqls', sqls: [''] };
  if (binding.kind === 'bad')
    return { kind: 'bad', rule: binding.rule, detail: binding.detail };
  return null;
}

function pushCollect(node: ts.Expression, job: EvalJob, stack: Job[]): boolean {
  if (!ts.isArrayLiteralExpression(node)) return false;
  const next: CollectJob = {
    op: 'collect',
    elements: [...node.elements],
    index: 0,
    strings: [],
    tables: [],
    scope: job.scope,
    box: job.box,
    phase: 'ask',
    child: freshBox(),
  };
  stack.push(next);
  return true;
}

function stepCollect(job: CollectJob, stack: Job[]): void {
  if (job.phase === 'take') {
    takeCollect(job, stack);
    return;
  }
  const element = job.elements[job.index];
  if (element === undefined) {
    job.box.value = finishCollect(job.strings, job.tables);
    return;
  }
  const expr = elementExpr(element);
  if (expr === null) {
    job.box.value = null;
    return;
  }
  job.phase = 'take';
  job.child = freshBox();
  stack.push(job);
  stack.push(evalJob(expr, job.scope, job.child));
}

function elementExpr(element: ts.Node): ts.Expression | null {
  if (ts.isSpreadElement(element)) return element.expression;
  if (ts.isExpression(element)) return element;
  return null;
}

function takeCollect(job: CollectJob, stack: Job[]): void {
  if (!pushCollected(job.child.value ?? null, job.strings, job.tables)) {
    job.box.value = null;
    return;
  }
  if (job.strings.length > 0 && job.tables.length > 0) {
    job.box.value = null;
    return;
  }
  job.index += 1;
  job.phase = 'ask';
  stack.push(job);
}

function pushCollected(
  resolved: Resolved | null,
  strings: string[],
  tables: string[]
): boolean {
  if (resolved === null) return false;
  if (resolved.kind === 'literal') {
    strings.push(resolved.value);
    return true;
  }
  if (resolved.kind === 'literals') {
    strings.push(...resolved.values);
    return true;
  }
  return pushCollectedTables(resolved, tables);
}

function pushCollectedTables(resolved: Resolved, tables: string[]): boolean {
  if (resolved.kind === 'table') {
    tables.push(resolved.name);
    return true;
  }
  if (resolved.kind === 'tables') {
    tables.push(...resolved.names);
    return true;
  }
  return false;
}

function finishCollect(
  strings: readonly string[],
  tables: readonly string[]
): Resolved {
  if (tables.length > 0) return { kind: 'tables', names: tables };
  return { kind: 'literals', values: strings };
}

function pushCond(node: ts.Expression, job: EvalJob, stack: Job[]): boolean {
  if (!ts.isConditionalExpression(node)) return false;
  const left = freshBox();
  const right = freshBox();
  const next: CondJob = {
    op: 'cond',
    whenTrue: node.whenTrue,
    whenFalse: node.whenFalse,
    scope: job.scope,
    box: job.box,
    phase: 'ask',
    left,
    right,
  };
  stack.push(next);
  return true;
}

function stepCond(job: CondJob, stack: Job[]): void {
  if (job.phase === 'take') {
    job.box.value = combineCond(
      job.left.value ?? null,
      job.right.value ?? null
    );
    return;
  }
  job.phase = 'take';
  stack.push(job);
  stack.push(evalJob(job.whenFalse, job.scope, job.right));
  stack.push(evalJob(job.whenTrue, job.scope, job.left));
}

function combineCond(
  left: Resolved | null,
  right: Resolved | null
): Resolved | null {
  if (left === null || right === null) return null;
  const bad = badSide(left, right);
  if (bad !== null) return bad;
  const sqls = bothSqls(left, right);
  if (sqls !== null) return sqls;
  return combineValues(left, right);
}

function badSide(left: Resolved, right: Resolved): Resolved | null {
  if (left.kind === 'bad') return left;
  if (right.kind === 'bad') return right;
  return null;
}

function bothSqls(left: Resolved, right: Resolved): Resolved | null {
  if (left.kind !== 'sqls' || right.kind !== 'sqls') return null;
  return { kind: 'sqls', sqls: [...left.sqls, ...right.sqls] };
}

function combineValues(left: Resolved, right: Resolved): Resolved {
  const literals = bothLiterals(left, right);
  if (literals !== null) return { kind: 'literals', values: literals };
  if (isParameter(left) && isParameter(right)) return { kind: 'value' };
  return {
    kind: 'bad',
    rule: 'sql-opaque-fragment',
    detail: 'conditional SQL mixes values and fragments',
  };
}

function bothLiterals(left: Resolved, right: Resolved): string[] | null {
  const first = literalValues(left);
  const second = literalValues(right);
  if (first === null || second === null) return null;
  return [...first, ...second];
}

function pushTagged(node: ts.Expression, job: EvalJob, stack: Job[]): boolean {
  if (!ts.isTaggedTemplateExpression(node)) return false;
  if (tagKind(node.tag, job.scope.env) !== 'sql') {
    job.box.value = null;
    return true;
  }
  if (ts.isNoSubstitutionTemplateLiteral(node.template)) {
    job.box.value = { kind: 'sqls', sqls: [node.template.text] };
    return true;
  }
  const next: SqlSpanJob = {
    op: 'sql-span',
    spans: node.template.templateSpans,
    index: 0,
    sqls: [node.template.head.text],
    scope: job.scope,
    box: job.box,
    phase: 'ask',
    child: freshBox(),
  };
  stack.push(next);
  return true;
}

function stepSqlSpan(job: SqlSpanJob, stack: Job[]): void {
  if (job.phase === 'take') {
    takeSqlSpan(job, stack);
    return;
  }
  const span = job.spans[job.index];
  if (span === undefined) {
    job.box.value = { kind: 'sqls', sqls: job.sqls };
    return;
  }
  job.phase = 'take';
  job.child = freshBox();
  stack.push(job);
  stack.push(evalJob(span.expression, job.scope, job.child));
}

function takeSqlSpan(job: SqlSpanJob, stack: Job[]): void {
  const span = job.spans[job.index];
  const resolved = job.child.value ?? null;
  if (span === undefined) {
    job.box.value = { kind: 'sqls', sqls: job.sqls };
    return;
  }
  if (resolved?.kind === 'bad') {
    job.box.value = resolved;
    return;
  }
  const pieces = resolved?.kind === 'sqls' ? resolved.sqls : ['?'];
  job.sqls = fan(job.sqls, pieces).map((sql) => `${sql}${span.literal.text}`);
  job.index += 1;
  job.phase = 'ask';
  stack.push(job);
}
