import ts from 'typescript';
import { functionByName, functionReturnsSql } from './sql-resolve-fn';
import type {
  Box,
  CallJob,
  IdentJob,
  InlineJob,
  Job,
  ReturnJob,
} from './sql-resolve-job';
import { evalJob, freshBox } from './sql-resolve-job';
import type { Session } from './sql-resolve-session';
import { returnExpressions, unwrap } from './sql-resolve-session';
import type { EvalScope, Resolved } from './sql-resolve-types';
import { IDENT_TEXT } from './sql-resolve-types';
import { limitBad, literalValues, storedBinding } from './sql-resolve-value';

export function queueCallback(
  stack: Job[],
  callback: ts.ArrowFunction | ts.FunctionExpression,
  scope: EvalScope,
  box: Box
): void {
  const body = callback.body;
  if (body === undefined) {
    box.value = null;
    return;
  }
  if (!ts.isBlock(body)) {
    stack.push(evalJob(body, scope, box));
    return;
  }
  const exprs = returnExpressions(body);
  if (exprs === null) {
    box.value = limitBad();
    return;
  }
  const job: ReturnJob = {
    op: 'return',
    exprs,
    index: 0,
    found: [],
    scope,
    box,
    phase: 'ask',
    child: freshBox(),
  };
  stack.push(job);
}

export function stepReturn(job: ReturnJob, stack: Job[]): void {
  if (job.phase === 'take') {
    keepReturn(job, stack);
    return;
  }
  const expr = job.exprs[job.index];
  if (expr === undefined) {
    finishReturns(job);
    return;
  }
  job.phase = 'take';
  job.child = freshBox();
  stack.push(job);
  stack.push(evalJob(expr, job.scope, job.child));
}

function keepReturn(job: ReturnJob, stack: Job[]): void {
  const resolved = job.child.value ?? null;
  if (resolved !== null) job.found.push(resolved);
  job.index += 1;
  job.phase = 'ask';
  stack.push(job);
}

function finishReturns(job: ReturnJob): void {
  const first = job.found[0];
  if (first === undefined) {
    job.box.value = null;
    return;
  }
  if (first.kind === 'bad') {
    job.box.value = first;
    return;
  }
  if (first.kind !== 'sqls') {
    job.box.value = first;
    return;
  }
  job.box.value = joinSqlReturns(job.found);
}

function joinSqlReturns(found: readonly Resolved[]): Resolved | null {
  const sqls: string[] = [];
  for (const item of found) {
    if (item.kind !== 'sqls') return null;
    sqls.push(...item.sqls);
  }
  return { kind: 'sqls', sqls };
}

export function queueInline(job: CallJob, stack: Job[]): void {
  const callee = unwrap(job.node.expression);
  if (!ts.isIdentifier(callee)) {
    job.box.value = null;
    return;
  }
  stack.push(inlineShell(job, callee.text));
}

function inlineShell(job: CallJob, callee: string): InlineJob {
  return {
    op: 'inline',
    node: job.node,
    scope: job.scope,
    box: job.box,
    phase: 'arg',
    callee,
    declarationBody: undefined,
    parameters: [],
    params: new Map(job.scope.env),
    argIndex: 0,
    pendingName: '',
    child: freshBox(),
  };
}

export function stepInline(
  job: InlineJob,
  stack: Job[],
  session: Session
): void {
  if (job.phase === 'take-arg') {
    takeInlineArg(job, stack);
    return;
  }
  if (job.phase === 'finish') {
    session.inlineStack.delete(job.callee);
    job.box.value = job.child.value === undefined ? null : job.child.value;
    return;
  }
  if (job.parameters.length === 0 && job.argIndex === 0)
    openInline(job, stack, session);
  else askInlineArg(job, stack);
}

function openInline(job: InlineJob, stack: Job[], session: Session): void {
  if (session.inlineStack.has(job.callee) || session.inlineStack.size >= 8) {
    job.box.value = null;
    return;
  }
  const declaration = functionByName(session, job.callee);
  if (declaration === null || declaration.body === undefined) {
    job.box.value = null;
    return;
  }
  if (!functionReturnsSql(session, declaration)) {
    job.box.value = null;
    return;
  }
  session.inlineStack.add(job.callee);
  job.declarationBody = declaration.body;
  job.parameters = [...declaration.parameters];
  askInlineArg(job, stack);
}

function askInlineArg(job: InlineJob, stack: Job[]): void {
  const parameter = job.parameters[job.argIndex];
  if (parameter === undefined) {
    finishInline(job, stack);
    return;
  }
  job.argIndex += 1;
  if (!ts.isIdentifier(parameter.name)) {
    stack.push(job);
    return;
  }
  const argument =
    job.node.arguments[job.argIndex - 1] ?? parameter.initializer;
  if (argument === undefined) {
    stack.push(job);
    return;
  }
  job.pendingName = parameter.name.text;
  job.phase = 'take-arg';
  job.child = freshBox();
  stack.push(job);
  stack.push(evalJob(argument, job.scope, job.child));
}

function takeInlineArg(job: InlineJob, stack: Job[]): void {
  const resolved = job.child.value ?? null;
  const stored =
    resolved === null || resolved.kind === 'bad'
      ? null
      : storedBinding(resolved);
  if (stored !== null) job.params.set(job.pendingName, stored);
  job.phase = 'arg';
  stack.push(job);
}

function finishInline(job: InlineJob, stack: Job[]): void {
  job.phase = 'finish';
  job.child = freshBox();
  const scope: EvalScope = {
    env: job.params,
    loops: job.scope.loops,
    engine: job.scope.engine,
  };
  stack.push(job);
  queueBody(stack, job.declarationBody, scope, job.child);
}

function queueBody(
  stack: Job[],
  body: ts.ConciseBody | undefined,
  scope: EvalScope,
  box: Box
): void {
  if (body === undefined) {
    box.value = null;
    return;
  }
  if (!ts.isBlock(body)) {
    stack.push(evalJob(body, scope, box));
    return;
  }
  const exprs = returnExpressions(body);
  if (exprs === null) {
    box.value = limitBad();
    return;
  }
  stack.push({
    op: 'return',
    exprs,
    index: 0,
    found: [],
    scope,
    box,
    phase: 'ask',
    child: freshBox(),
  });
}

export function stepIdent(job: IdentJob, stack: Job[]): void {
  if (job.phase === 'take') {
    job.box.value = identResult(
      job.called,
      job.child.value ?? null,
      job.scope.engine
    );
    return;
  }
  const argument = job.node.arguments[0];
  if (argument === undefined) {
    job.box.value = {
      kind: 'bad',
      rule: 'sql-dynamic-ident',
      detail: `${job.called}() needs an argument`,
    };
    return;
  }
  job.phase = 'take';
  job.child = freshBox();
  stack.push(job);
  stack.push(evalJob(argument, job.scope, job.child));
}

function identResult(
  called: 'ident' | 'idents' | 'raw' | 'unsafe',
  resolved: Resolved | null,
  engine: boolean
): Resolved {
  if (called === 'raw' || called === 'unsafe')
    return rawResult(called, resolved, engine);
  return nameResult(called, resolved, engine);
}

function rawResult(
  called: 'raw' | 'unsafe',
  resolved: Resolved | null,
  engine: boolean
): Resolved {
  const literals = staticLiterals(resolved);
  const rule = called === 'raw' ? 'sql-raw' : 'sql-unsafe';
  if (literals === null || literals.length === 0)
    return {
      kind: 'bad',
      rule,
      detail: `${called}() argument is not static SQL text. Use ident() or idents() for names.`,
    };
  if (engine) return { kind: 'sqls', sqls: [...literals] };
  return {
    kind: 'bad',
    rule,
    detail: `${called}() builds SQL from a string. Use ident() or idents() for names, and keep engine SQL in an engine-boundary file.`,
  };
}

function nameResult(
  called: 'ident' | 'idents',
  resolved: Resolved | null,
  engine: boolean
): Resolved {
  const literals = staticLiterals(resolved);
  if (engine && dynamicName(literals))
    return { kind: 'sqls', sqls: ['dynamic_name'] };
  if (resolved === null || resolved.kind === 'bad')
    return resolved ?? identBad(called, 'argument is not a static identifier');
  if (literals === null)
    return identBad(called, 'argument is not a static identifier');
  if (rejectedName(literals))
    return identBad(called, 'only accepts static identifiers');
  return {
    kind: 'sqls',
    sqls: called === 'idents' ? [literals.join(', ')] : [...literals],
  };
}

function staticLiterals(resolved: Resolved | null): readonly string[] | null {
  if (resolved === null || resolved.kind === 'bad') return null;
  return literalValues(resolved);
}

function dynamicName(literals: readonly string[] | null): boolean {
  if (literals === null) return true;
  return literals.some((value) => !IDENT_TEXT.test(value));
}

function rejectedName(literals: readonly string[]): boolean {
  if (literals.length === 0) return true;
  return literals.some((value) => !IDENT_TEXT.test(value));
}

function identBad(called: 'ident' | 'idents', detail: string): Resolved {
  return {
    kind: 'bad',
    rule: 'sql-dynamic-ident',
    detail: `${called}() ${detail}`,
  };
}
