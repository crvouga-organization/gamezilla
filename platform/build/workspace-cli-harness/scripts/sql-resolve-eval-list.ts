import ts from 'typescript';
import { mapRepJob, queueCallback } from './sql-resolve-eval-call';
import type {
  ArrayPartsJob,
  BulkRowsJob,
  Job,
  ListJob,
  ListPartsJob,
  MapPartsJob,
  PartsBox,
  RowBox,
  RowJob,
} from './sql-resolve-job';
import { evalJob, freshBox, freshParts } from './sql-resolve-job';
import {
  asPieces,
  combineParts,
  fanOverflow,
  glueBad,
  isParts,
  mapCallback,
  opaqueList,
  piecesFromResolved,
} from './sql-resolve-parts';
import { unwrap } from './sql-resolve-session';
import type { EvalScope, Resolved } from './sql-resolve-types';
import { literalValues } from './sql-resolve-value';

function isStringRow(
  value: readonly string[] | Resolved
): value is readonly string[] {
  return Array.isArray(value);
}

function freshRow(): RowBox {
  return { value: undefined };
}

const GLUE = [
  { index: 1, fallback: ',' },
  { index: 2, fallback: '' },
  { index: 3, fallback: '' },
] as const;

export function stepListJobs(job: Job, stack: Job[]): boolean {
  if (job.op === 'list') {
    stepList(job, stack);
    return true;
  }
  if (job.op === 'list-parts') {
    stepListParts(job, stack);
    return true;
  }
  if (job.op === 'array-parts') {
    stepArrayParts(job, stack);
    return true;
  }
  if (job.op === 'map-parts') {
    stepMapParts(job, stack);
    return true;
  }
  if (job.op === 'bulk-rows') {
    stepBulkRows(job, stack);
    return true;
  }
  if (job.op === 'row') {
    stepRow(job, stack);
    return true;
  }
  return false;
}

function stepList(job: ListJob, stack: Job[]): void {
  if (job.phase === 'take') {
    takeGlue(job, stack);
    return;
  }
  if (job.phase === 'parts') {
    takeParts(job);
    return;
  }
  askGlue(job, stack);
}

function askGlue(job: ListJob, stack: Job[]): void {
  if (job.node.arguments[0] === undefined) {
    job.box.value = opaqueList(job.kind);
    return;
  }
  const glue = GLUE[job.glueIndex];
  if (glue === undefined) {
    startParts(job, stack);
    return;
  }
  const expr = job.node.arguments[glue.index];
  if (expr === undefined) {
    storeGlue(job, glue.fallback);
    job.glueIndex += 1;
    stack.push(job);
    return;
  }
  job.phase = 'take';
  job.child = freshBox();
  stack.push(job);
  stack.push(evalJob(expr, job.scope, job.child));
}

function takeGlue(job: ListJob, stack: Job[]): void {
  const resolved = job.child.value ?? null;
  if (resolved?.kind !== 'literal') {
    job.box.value = glueBad();
    return;
  }
  storeGlue(job, resolved.value);
  job.glueIndex += 1;
  job.phase = 'ask';
  stack.push(job);
}

function storeGlue(job: ListJob, value: string): void {
  if (job.glueIndex === 0) job.separator = value;
  else if (job.glueIndex === 1) job.prefix = value;
  else job.suffix = value;
}

function startParts(job: ListJob, stack: Job[]): void {
  const list = job.node.arguments[0];
  job.phase = 'parts';
  job.parts = freshParts();
  stack.push(job);
  if (list === undefined) return;
  if (job.kind === 'bulk') {
    stack.push(bulkJob(list, job.separator, job.scope, job.parts));
    return;
  }
  stack.push(partsJob(list, job.scope, job.parts));
}

function takeParts(job: ListJob): void {
  const parts = job.parts.value;
  if (parts === undefined || parts === null) {
    job.box.value = opaqueList(job.kind);
    return;
  }
  if (!isParts(parts)) {
    job.box.value = parts;
    return;
  }
  if (job.kind === 'join' && parts.length === 0) {
    job.box.value = opaqueList('join');
    return;
  }
  const sqls = combineParts(parts, job.separator, job.prefix, job.suffix);
  job.box.value =
    sqls === null ? fanOverflow(job.kind) : { kind: 'sqls', sqls };
}

function partsJob(
  expr: ts.Expression,
  scope: EvalScope,
  box: PartsBox
): ListPartsJob {
  return {
    op: 'list-parts',
    expr,
    scope,
    box,
    phase: 'array',
    childParts: freshParts(),
    child: freshBox(),
  };
}

function stepListParts(job: ListPartsJob, stack: Job[]): void {
  if (job.phase === 'array' || job.phase === 'after-array') {
    stepArraySide(job, stack);
    return;
  }
  if (job.phase === 'map' || job.phase === 'after-map') {
    stepMapSide(job, stack);
    return;
  }
  stepEvalSide(job, stack);
}

function stepArraySide(job: ListPartsJob, stack: Job[]): void {
  if (job.phase === 'array') {
    job.phase = 'after-array';
    job.childParts = freshParts();
    stack.push(job);
    stack.push(arrayJob(job.expr, job.scope, job.childParts));
    return;
  }
  if (keptParts(job)) return;
  const node = unwrap(job.expr);
  if (!ts.isCallExpression(node)) {
    job.phase = 'eval';
    stack.push(job);
    return;
  }
  job.phase = 'map';
  job.childParts = freshParts();
  stack.push(job);
  stack.push(mapJob(node, job.scope, job.childParts));
}

function stepMapSide(job: ListPartsJob, stack: Job[]): void {
  if (keptParts(job)) return;
  job.phase = 'eval';
  stack.push(job);
}

function stepEvalSide(job: ListPartsJob, stack: Job[]): void {
  if (job.phase === 'eval') {
    job.phase = 'after-eval';
    job.child = freshBox();
    stack.push(job);
    stack.push(evalJob(job.expr, job.scope, job.child));
    return;
  }
  job.box.value = piecesFromResolved(job.child.value ?? null);
}

function keptParts(job: ListPartsJob): boolean {
  const parts = job.childParts.value;
  if (parts === undefined || parts === null) return false;
  job.box.value = parts;
  return true;
}

function arrayJob(
  expr: ts.Expression,
  scope: EvalScope,
  box: PartsBox
): ArrayPartsJob {
  const node = unwrap(expr);
  const elements = ts.isArrayLiteralExpression(node) ? [...node.elements] : [];
  return {
    op: 'array-parts',
    elements,
    index: 0,
    parts: [],
    scope,
    box,
    phase: 'ask',
    child: freshBox(),
    active: ts.isArrayLiteralExpression(node),
  };
}

function stepArrayParts(job: ArrayPartsJob, stack: Job[]): void {
  if (!job.active) {
    job.box.value = null;
    return;
  }
  if (job.phase === 'take') {
    takeArrayPart(job, stack);
    return;
  }
  const element = job.elements[job.index];
  if (element === undefined) {
    job.box.value = job.parts;
    return;
  }
  if (!ts.isExpression(element)) {
    job.box.value = null;
    return;
  }
  job.phase = 'take';
  job.child = freshBox();
  stack.push(job);
  stack.push(evalJob(element, job.scope, job.child));
}

function takeArrayPart(job: ArrayPartsJob, stack: Job[]): void {
  const piece = asPieces(job.child.value ?? null);
  if (!isStringRow(piece)) {
    job.box.value = piece;
    return;
  }
  job.parts.push(piece);
  job.index += 1;
  job.phase = 'ask';
  stack.push(job);
}

function mapJob(
  node: ts.CallExpression,
  scope: EvalScope,
  box: PartsBox
): MapPartsJob {
  return {
    op: 'map-parts',
    node,
    scope,
    box,
    phase: 'start',
    callback: null,
    param: '',
    samples: [],
    index: 0,
    parts: [],
    child: freshBox(),
    childParts: freshParts(),
  };
}

function stepMapParts(job: MapPartsJob, stack: Job[]): void {
  if (job.phase === 'start') {
    startMapParts(job, stack);
    return;
  }
  if (job.phase === 'sample') {
    readMapParts(job, stack);
    return;
  }
  if (job.phase === 'ask') {
    askMapPart(job, stack);
    return;
  }
  if (job.phase === 'rep') {
    job.box.value = piecesFromResolved(job.child.value ?? null);
    return;
  }
  takeMapPart(job, stack);
}

function startMapParts(job: MapPartsJob, stack: Job[]): void {
  const callback = mapCallback(job.node);
  if (
    callback === null ||
    !ts.isPropertyAccessExpression(job.node.expression)
  ) {
    job.box.value = null;
    return;
  }
  const parameter = callback.parameters[0];
  if (parameter === undefined || !ts.isIdentifier(parameter.name)) {
    job.box.value = null;
    return;
  }
  job.callback = callback;
  job.param = parameter.name.text;
  job.phase = 'sample';
  job.child = freshBox();
  stack.push(job);
  stack.push(evalJob(job.node.expression.expression, job.scope, job.child));
}

function readMapParts(job: MapPartsJob, stack: Job[]): void {
  const resolved = job.child.value ?? null;
  const values = resolved === null ? null : literalValues(resolved);
  if (values === null) {
    job.phase = 'rep';
    job.child = freshBox();
    stack.push(job);
    stack.push(mapRepJob(job.node, job.scope, job.child));
    return;
  }
  job.samples = values;
  job.index = 0;
  job.parts = [];
  job.phase = 'ask';
  stack.push(job);
}

function askMapPart(job: MapPartsJob, stack: Job[]): void {
  const sample = job.samples[job.index];
  const callback = job.callback;
  if (sample === undefined || callback === null) {
    job.box.value = job.parts;
    return;
  }
  const next = new Map(job.scope.env);
  next.set(job.param, { kind: 'text', value: sample });
  job.child = freshBox();
  job.phase = 'take';
  stack.push(job);
  queueCallback(stack, callback, { ...job.scope, env: next }, job.child);
}

function takeMapPart(job: MapPartsJob, stack: Job[]): void {
  const piece = asPieces(job.child.value ?? null);
  if (!isStringRow(piece)) {
    job.box.value = piece;
    return;
  }
  job.parts.push(piece);
  job.index += 1;
  job.phase = 'ask';
  stack.push(job);
}

function bulkJob(
  expr: ts.Expression,
  separator: string,
  scope: EvalScope,
  box: PartsBox
): BulkRowsJob {
  const node = unwrap(expr);
  const elements = ts.isArrayLiteralExpression(node) ? [...node.elements] : [];
  return {
    op: 'bulk-rows',
    expr,
    separator,
    scope,
    box,
    phase: ts.isArrayLiteralExpression(node) ? 'ask' : 'map',
    elements,
    index: 0,
    rows: [],
    childParts: freshRow(),
  };
}

function stepBulkRows(job: BulkRowsJob, stack: Job[]): void {
  if (job.phase === 'map') {
    startBulkMap(job, stack);
    return;
  }
  if (job.phase === 'take') {
    takeBulkRow(job, stack);
    return;
  }
  const element = job.elements[job.index];
  if (element === undefined) {
    job.box.value = job.rows;
    return;
  }
  if (!ts.isExpression(element)) {
    job.box.value = null;
    return;
  }
  job.phase = 'take';
  job.childParts = freshRow();
  stack.push(job);
  stack.push(rowJob(element, job.separator, job.scope, job.childParts));
}

function takeBulkRow(job: BulkRowsJob, stack: Job[]): void {
  const row = job.childParts.value;
  if (row === undefined || row === null) {
    job.box.value = null;
    return;
  }
  if (!isStringRow(row)) {
    job.box.value = row;
    return;
  }
  job.rows.push(row);
  job.index += 1;
  job.phase = 'ask';
  stack.push(job);
}

function startBulkMap(job: BulkRowsJob, stack: Job[]): void {
  const node = unwrap(job.expr);
  const body = bulkMapBody(node);
  if (body === null) {
    job.box.value = null;
    return;
  }
  job.phase = 'take';
  job.elements = [];
  job.childParts = freshRow();
  stack.push(job);
  stack.push(rowJob(body, job.separator, job.scope, job.childParts));
}

function bulkMapBody(node: ts.Expression): ts.Expression | null {
  if (
    !ts.isCallExpression(node) ||
    !ts.isPropertyAccessExpression(node.expression)
  )
    return null;
  if (node.expression.name.text !== 'map') return null;
  const callback = node.arguments[0];
  if (callback === undefined) return null;
  if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback))
    return null;
  return conciseArray(callback);
}

function conciseArray(
  callback: ts.ArrowFunction | ts.FunctionExpression
): ts.Expression | null {
  const body = callback.body;
  if (body === undefined || ts.isBlock(body)) return null;
  return ts.isArrayLiteralExpression(unwrap(body)) ? body : null;
}

function rowJob(
  expr: ts.Expression,
  separator: string,
  scope: EvalScope,
  box: RowBox
): RowJob {
  return {
    op: 'row',
    expr,
    separator,
    scope,
    box,
    phase: 'ask',
    childParts: freshParts(),
  };
}

function stepRow(job: RowJob, stack: Job[]): void {
  if (job.phase === 'take') {
    finishRow(job);
    return;
  }
  job.phase = 'take';
  job.childParts = freshParts();
  stack.push(job);
  stack.push(arrayJob(job.expr, job.scope, job.childParts));
}

function finishRow(job: RowJob): void {
  const parts = job.childParts.value;
  if (parts === undefined || parts === null) {
    job.box.value = null;
    return;
  }
  if (!isParts(parts)) {
    job.box.value = parts;
    return;
  }
  const sqls = combineParts(parts, job.separator, '(', ')');
  job.box.value = sqls === null ? null : sqls;
}
