import ts from 'typescript';
import { evalExpr } from './sql-resolve-eval';
import type { Session } from './sql-resolve-session';
import { childNodes, makeIssue } from './sql-resolve-session';
import { isPrimitiveArrayType } from './sql-resolve-shape';
import type { Binding } from './sql-resolve-types';
import { STEP_LIMIT, STEP_LIMIT_DETAIL } from './sql-resolve-types';
import { loopValues, storedBinding } from './sql-resolve-value';
import {
  bindFileImports,
  reportRawImports,
  seedTopLevel,
} from './sql-resolve-walk-bind';
import type { WalkFrame, WalkPlan, WalkTarget } from './sql-resolve-walk-frame';
import { enterFrame, scopeOf } from './sql-resolve-walk-frame';
import { notePropertyIssues, noteTail } from './sql-resolve-walk-notes';

export function walkSource(session: Session, path: string): void {
  const file = session.facts.get(path);
  if (file === undefined) return;
  const engine = session.input.engine(path);
  session.inlinePath = path;
  const env = new Map<string, Binding>();
  const deferred = bindFileImports(session, file, engine, env);
  seedTopLevel(session, file.source, env, engine);
  walkNode(
    session,
    enterFrame({
      node: file.source,
      path,
      source: file.source,
      env,
      loops: new Map(),
      engine,
    })
  );
  reportRawImports(session, file, env, deferred);
}

function walkNode(session: Session, root: WalkFrame): void {
  const stack: WalkFrame[] = [root];
  for (let steps = 0; steps < STEP_LIMIT; steps += 1) {
    if (stack.length === 0) return;
    const frame = stack.pop();
    if (frame === undefined) return;
    stepFrame(frame, stack, session);
  }
  const frame = stack.at(-1);
  if (frame === undefined) return;
  session.issues.push(
    makeIssue(
      { path: frame.path, source: frame.source, node: frame.node },
      'sql-unsupported',
      STEP_LIMIT_DETAIL
    )
  );
}

function stepFrame(
  frame: WalkFrame,
  stack: WalkFrame[],
  session: Session
): void {
  if (frame.phase === 'children') {
    stepChildren(frame, stack);
    return;
  }
  applyPlan(frame, walkPlan(frame, session), stack);
}

function stepChildren(frame: WalkFrame, stack: WalkFrame[]): void {
  const child = frame.children[frame.index];
  if (child === undefined) return;
  frame.index += 1;
  stack.push(frame);
  stack.push(
    enterFrame({
      node: child,
      path: frame.path,
      source: frame.source,
      env: frame.env,
      loops: frame.loops,
      engine: frame.engine,
    })
  );
}

function applyPlan(frame: WalkFrame, plan: WalkPlan, stack: WalkFrame[]): void {
  if (plan.kind === 'stop') return;
  if (plan.kind === 'only') {
    stack.push(
      enterFrame({
        node: plan.node,
        path: frame.path,
        source: frame.source,
        env: plan.env,
        loops: plan.loops,
        engine: frame.engine,
      })
    );
    return;
  }
  if (plan.kind === 'pair') {
    pushPair(frame, plan, stack);
    return;
  }
  frame.phase = 'children';
  frame.children = childNodes(frame.node);
  frame.index = 0;
  stack.push(frame);
}

function pushPair(
  frame: WalkFrame,
  plan: { readonly first: WalkTarget; readonly second: WalkTarget },
  stack: WalkFrame[]
): void {
  stack.push(
    enterFrame({
      node: plan.second.node,
      path: frame.path,
      source: frame.source,
      env: plan.second.env,
      loops: plan.second.loops,
      engine: frame.engine,
    })
  );
  stack.push(
    enterFrame({
      node: plan.first.node,
      path: frame.path,
      source: frame.source,
      env: plan.first.env,
      loops: plan.first.loops,
      engine: frame.engine,
    })
  );
}

function walkPlan(frame: WalkFrame, session: Session): WalkPlan {
  const early = earlyPlan(frame, session);
  if (early !== null) return early;
  noteVariable(frame, session);
  const mapped = callPlan(frame, session);
  if (mapped !== null) return mapped;
  noteTail(frame, session);
  return { kind: 'children' };
}

function earlyPlan(frame: WalkFrame, session: Session): WalkPlan | null {
  const fn = functionPlan(frame);
  if (fn !== null) return fn;
  const chunk = chunkPlan(frame, session);
  if (chunk !== null) return chunk;
  return forOfPlan(frame, session);
}

function functionPlan(frame: WalkFrame): WalkPlan | null {
  if (!isFunctionLike(frame.node) || frame.node.body === undefined) return null;
  const env = new Map(frame.env);
  bindValueParams(frame.node, env);
  return { kind: 'only', node: frame.node.body, env, loops: frame.loops };
}

function isFunctionLike(node: ts.Node): node is ts.FunctionLikeDeclaration {
  return isFunctionForm(node) || isAccessorForm(node);
}

function isFunctionForm(node: ts.Node): boolean {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node)
  );
}

function isAccessorForm(node: ts.Node): boolean {
  return ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node);
}

function bindValueParams(
  node: ts.FunctionLikeDeclaration,
  env: Map<string, Binding>
): void {
  for (const parameter of node.parameters) {
    if (
      !ts.isIdentifier(parameter.name) ||
      !isPrimitiveArrayType(parameter.type)
    )
      continue;
    env.set(parameter.name.text, { kind: 'value' });
  }
}

function chunkPlan(frame: WalkFrame, session: Session): WalkPlan | null {
  const call = chunkCall(frame.node);
  if (call === null || !chunkValues(session, frame, call)) return null;
  const env = new Map(frame.env);
  env.set(call.param, { kind: 'value' });
  return {
    kind: 'pair',
    first: { node: call.items, env: frame.env, loops: frame.loops },
    second: { node: call.body, env, loops: frame.loops },
  };
}

type ChunkCall = {
  readonly items: ts.Expression;
  readonly body: ts.Node;
  readonly param: string;
  readonly parameter: ts.ParameterDeclaration;
};

function chunkCall(node: ts.Node): ChunkCall | null {
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression))
    return null;
  const name = node.expression.text;
  if (name !== 'runSqlChunks' && name !== 'querySqlChunks') return null;
  return chunkShape(node);
}

function chunkShape(node: ts.CallExpression): ChunkCall | null {
  const items = node.arguments[0];
  const callback = node.arguments[2];
  if (items === undefined || callback === undefined) return null;
  if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback))
    return null;
  if (callback.body === undefined) return null;
  const parameter = callback.parameters[0];
  if (parameter === undefined || !ts.isIdentifier(parameter.name)) return null;
  return { items, body: callback.body, param: parameter.name.text, parameter };
}

function chunkValues(
  session: Session,
  frame: WalkFrame,
  call: ChunkCall
): boolean {
  if (isValueList(session, frame, call.items)) return true;
  return isPrimitiveArrayType(call.parameter.type);
}

function isValueList(
  session: Session,
  frame: WalkFrame,
  expr: ts.Expression
): boolean {
  const resolved = evalExpr(session, expr, scopeOf(frame));
  return (
    resolved?.kind === 'value' ||
    resolved?.kind === 'literal' ||
    resolved?.kind === 'literals'
  );
}

function forOfPlan(frame: WalkFrame, session: Session): WalkPlan | null {
  if (!ts.isForOfStatement(frame.node)) return null;
  if (!ts.isVariableDeclarationList(frame.node.initializer)) return null;
  const declaration = frame.node.initializer.declarations[0];
  if (declaration === undefined || !ts.isIdentifier(declaration.name))
    return null;
  const values = loopValues(
    evalExpr(session, frame.node.expression, scopeOf(frame))
  );
  if (values === null) return null;
  const loops = new Map(frame.loops);
  loops.set(declaration.name.text, values);
  return { kind: 'only', node: frame.node.statement, env: frame.env, loops };
}

function noteVariable(frame: WalkFrame, session: Session): void {
  const node = frame.node;
  if (!ts.isVariableDeclaration(node) || !ts.isIdentifier(node.name)) return;
  if (node.initializer === undefined) return;
  const resolved = evalExpr(session, node.initializer, scopeOf(frame));
  const stored = resolved === null ? null : storedBinding(resolved);
  if (stored !== null) frame.env.set(node.name.text, stored);
  else if (isPrimitiveArrayType(node.type))
    frame.env.set(node.name.text, { kind: 'value' });
}

function callPlan(frame: WalkFrame, session: Session): WalkPlan | null {
  const property = propertyPlan(frame, session);
  if (property !== null) return property;
  return mapSqlPlan(frame, session);
}

function propertyPlan(frame: WalkFrame, session: Session): WalkPlan | null {
  const node = frame.node;
  if (
    !ts.isCallExpression(node) ||
    !ts.isPropertyAccessExpression(node.expression)
  )
    return null;
  const name = node.expression.name.text;
  notePropertyIssues(frame, session, name);
  if (name !== 'map' && name !== 'mapSqlPerTable') return null;
  const callback = node.arguments[1] ?? node.arguments[0];
  return callbackLoop(frame, session, propertyIterable(node, name), callback);
}

function propertyIterable(
  node: ts.CallExpression,
  name: string
): ts.Expression | undefined {
  if (name === 'map' && ts.isPropertyAccessExpression(node.expression))
    return node.expression.expression;
  return node.arguments[0];
}

function mapSqlPlan(frame: WalkFrame, session: Session): WalkPlan | null {
  const node = frame.node;
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression))
    return null;
  if (node.expression.text !== 'mapSqlPerTable') return null;
  return callbackLoop(frame, session, node.arguments[0], node.arguments[1]);
}

function callbackLoop(
  frame: WalkFrame,
  session: Session,
  iterable: ts.Expression | undefined,
  callback: ts.Expression | undefined
): WalkPlan | null {
  if (!isCallback(callback) || iterable === undefined) return null;
  const values = loopValues(evalExpr(session, iterable, scopeOf(frame)));
  const parameter = callback.parameters[0];
  if (
    values === null ||
    parameter === undefined ||
    !ts.isIdentifier(parameter.name)
  )
    return null;
  if (callback.body === undefined) return { kind: 'stop' };
  const loops = new Map(frame.loops);
  loops.set(parameter.name.text, values);
  return { kind: 'only', node: callback.body, env: frame.env, loops };
}

function isCallback(
  callback: ts.Expression | undefined
): callback is ts.ArrowFunction | ts.FunctionExpression {
  return (
    callback !== undefined &&
    (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))
  );
}
