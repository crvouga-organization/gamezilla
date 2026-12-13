import ts from 'typescript';
import {
  queueCallback,
  queueInline,
  stepIdent,
  stepInline,
  stepReturn,
} from './sql-resolve-eval-inline';
import type {
  Box,
  CallJob,
  IdentJob,
  Job,
  MapLitJob,
  MapRepJob,
} from './sql-resolve-job';
import { evalJob, freshBox } from './sql-resolve-job';
import { mapCallback } from './sql-resolve-parts';
import type { Session } from './sql-resolve-session';
import { callbackBuildsSql, definedTable } from './sql-resolve-shape';
import type { EvalScope, Resolved } from './sql-resolve-types';
import { literalValues, loopValues, tagKind } from './sql-resolve-value';

export { queueCallback };

export function stepCallJobs(
  job: Job,
  stack: Job[],
  session: Session
): boolean {
  if (job.op === 'call') {
    stepCall(job, stack);
    return true;
  }
  if (job.op === 'map-lit') {
    stepMapLit(job, stack);
    return true;
  }
  if (job.op === 'map-rep') {
    stepMapRep(job, stack);
    return true;
  }
  if (job.op === 'inline') {
    stepInline(job, stack, session);
    return true;
  }
  if (job.op === 'return') {
    stepReturn(job, stack);
    return true;
  }
  if (job.op === 'ident') {
    stepIdent(job, stack);
    return true;
  }
  return false;
}

function stepCall(job: CallJob, stack: Job[]): void {
  if (job.phase === 'defined') {
    openCall(job, stack);
    return;
  }
  if (job.phase === 'after-map') {
    openRep(job, stack);
    return;
  }
  if (settled(job.child.value)) {
    job.box.value = job.child.value;
    return;
  }
  dispatchCall(job, stack);
}

function openCall(job: CallJob, stack: Job[]): void {
  const defined = definedTable(job.node);
  if (defined !== null) {
    job.box.value = defined;
    return;
  }
  job.phase = 'after-map';
  job.child = freshBox();
  stack.push(job);
  stack.push(mapLitJob(job.node, job.scope, job.child));
}

function openRep(job: CallJob, stack: Job[]): void {
  if (settled(job.child.value)) {
    job.box.value = job.child.value;
    return;
  }
  job.phase = 'after-rep';
  job.child = freshBox();
  stack.push(job);
  stack.push(mapRepJob(job.node, job.scope, job.child));
}

function settled(value: Resolved | null | undefined): value is Resolved {
  return value !== null && value !== undefined;
}

function dispatchCall(job: CallJob, stack: Job[]): void {
  const called = tagKind(job.node.expression, job.scope.env);
  if (called === null || called === 'sql') {
    queueInline(job, stack);
    return;
  }
  if (called === 'empty') {
    job.box.value = { kind: 'sqls', sqls: [''] };
    return;
  }
  if (called === 'join' || called === 'bulk') {
    stack.push(listShell(job, called));
    return;
  }
  if (isNameCall(called)) {
    stack.push(identShell(job, called));
    return;
  }
  queueInline(job, stack);
}

function isNameCall(
  called: string
): called is 'ident' | 'idents' | 'raw' | 'unsafe' {
  return (
    called === 'ident' ||
    called === 'idents' ||
    called === 'raw' ||
    called === 'unsafe'
  );
}

function listShell(job: CallJob, kind: 'join' | 'bulk'): Job {
  return {
    op: 'list',
    kind,
    node: job.node,
    scope: job.scope,
    box: job.box,
    phase: 'ask',
    glueIndex: 0,
    separator: ',',
    prefix: '',
    suffix: '',
    child: freshBox(),
    parts: { value: undefined },
  };
}

function identShell(
  job: CallJob,
  called: 'ident' | 'idents' | 'raw' | 'unsafe'
): IdentJob {
  return {
    op: 'ident',
    called,
    node: job.node,
    scope: job.scope,
    box: job.box,
    phase: 'ask',
    child: freshBox(),
  };
}

function mapLitJob(
  node: ts.CallExpression,
  scope: EvalScope,
  box: Box
): MapLitJob {
  return {
    op: 'map-lit',
    node,
    scope,
    box,
    phase: 'start',
    callback: null,
    param: '',
    samples: [],
    index: 0,
    values: [],
    child: freshBox(),
  };
}

export function mapRepJob(
  node: ts.CallExpression,
  scope: EvalScope,
  box: Box
): MapRepJob {
  return {
    op: 'map-rep',
    node,
    scope,
    box,
    phase: 'start',
    callback: null,
    child: freshBox(),
  };
}

function stepMapLit(job: MapLitJob, stack: Job[]): void {
  if (job.phase === 'start') {
    startMapLit(job, stack);
    return;
  }
  if (job.phase === 'sample') {
    takeMapSamples(job, stack);
    return;
  }
  if (job.phase === 'ask') {
    askMapBody(job, stack);
    return;
  }
  takeMapBody(job, stack);
}

function startMapLit(job: MapLitJob, stack: Job[]): void {
  const ready = mapLitReady(job.node);
  if (ready === null) {
    job.box.value = null;
    return;
  }
  job.callback = ready.callback;
  job.param = ready.param;
  job.phase = 'sample';
  job.child = freshBox();
  stack.push(job);
  stack.push(evalJob(ready.receiver, job.scope, job.child));
}

function mapLitReady(node: ts.CallExpression): {
  callback: ts.ArrowFunction | ts.FunctionExpression;
  param: string;
  receiver: ts.Expression;
} | null {
  const callback = mapCallback(node);
  if (callback === null || !ts.isPropertyAccessExpression(node.expression))
    return null;
  const parameter = callback.parameters[0];
  if (parameter === undefined || !ts.isIdentifier(parameter.name)) return null;
  return {
    callback,
    param: parameter.name.text,
    receiver: node.expression.expression,
  };
}

function takeMapSamples(job: MapLitJob, stack: Job[]): void {
  const samples = loopValues(job.child.value ?? null);
  if (samples === null || samples.length === 0 || samples.length > 64) {
    job.box.value = null;
    return;
  }
  job.samples = samples;
  job.index = 0;
  job.values = [];
  job.phase = 'ask';
  stack.push(job);
}

function askMapBody(job: MapLitJob, stack: Job[]): void {
  const sample = job.samples[job.index];
  const callback = job.callback;
  if (sample === undefined || callback === null) {
    job.box.value = { kind: 'literals', values: job.values };
    return;
  }
  const next = new Map(job.scope.env);
  next.set(job.param, { kind: 'text', value: sample });
  job.child = freshBox();
  job.phase = 'take';
  stack.push(job);
  queueCallback(stack, callback, { ...job.scope, env: next }, job.child);
}

function takeMapBody(job: MapLitJob, stack: Job[]): void {
  const value = oneLiteral(job.child.value ?? null);
  if (value === undefined) {
    job.box.value = null;
    return;
  }
  job.values.push(value);
  job.index += 1;
  job.phase = 'ask';
  stack.push(job);
}

function oneLiteral(body: Resolved | null): string | undefined {
  if (body === null || body.kind === 'bad') return undefined;
  const literals = literalValues(body);
  return literals?.length === 1 ? literals[0] : undefined;
}

function stepMapRep(job: MapRepJob, stack: Job[]): void {
  if (job.phase === 'start') {
    startMapRep(job, stack);
    return;
  }
  if (job.phase === 'body') {
    askRepBody(job, stack);
    return;
  }
  job.box.value = repResult(job.child.value ?? null, job.callback);
}

function startMapRep(job: MapRepJob, stack: Job[]): void {
  const callback = mapCallback(job.node);
  if (
    callback === null ||
    !ts.isPropertyAccessExpression(job.node.expression)
  ) {
    job.box.value = null;
    return;
  }
  job.callback = callback;
  job.phase = 'body';
  job.child = freshBox();
  stack.push(job);
  stack.push(evalJob(job.node.expression.expression, job.scope, job.child));
}

function askRepBody(job: MapRepJob, stack: Job[]): void {
  const callback = job.callback;
  const samples = loopValues(job.child.value ?? null);
  if (callback === null || samples !== null || !repParam(callback)) {
    job.box.value = null;
    return;
  }
  const parameter = callback.parameters[0];
  if (parameter === undefined || !ts.isIdentifier(parameter.name)) {
    job.box.value = null;
    return;
  }
  const next = new Map(job.scope.env);
  next.set(parameter.name.text, { kind: 'value' });
  job.child = freshBox();
  job.phase = 'take';
  stack.push(job);
  queueCallback(stack, callback, { ...job.scope, env: next }, job.child);
}

function repParam(callback: ts.ArrowFunction | ts.FunctionExpression): boolean {
  const parameter = callback.parameters[0];
  return parameter !== undefined && ts.isIdentifier(parameter.name);
}

function repResult(
  body: Resolved | null,
  callback: ts.ArrowFunction | ts.FunctionExpression | null
): Resolved | null {
  if (body?.kind === 'bad') return body;
  if (body?.kind === 'sqls')
    return { kind: 'sqls', sqls: body.sqls.slice(0, 1) };
  if (body === null && callback !== null && callbackBuildsSql(callback))
    return null;
  if (body === null || parameterBody(body)) return { kind: 'value' };
  return null;
}

function parameterBody(body: Resolved | null): boolean {
  return (
    body?.kind === 'value' ||
    body?.kind === 'literal' ||
    body?.kind === 'literals'
  );
}
