import ts from 'typescript';
import { statements } from './sql-alternatives';
import {
  bodyValue,
  bound,
  type Eval,
  type Request,
  type Scope,
  type Steps,
  valueOf,
} from './sql-eval-base';
import { listSteps } from './sql-eval-lists';
import {
  buildsSql,
  type Mapper,
  mapperOf,
  representative,
} from './sql-eval-map';
import { unwrap } from './sql-lexical';
import { settled } from './sql-machine';
import type { FunctionNode } from './sql-modules';
import {
  type Binding,
  type Builtin,
  bad,
  literalsOf,
  loopValues,
  type Value,
} from './sql-value';

export const IDENT_TEXT = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)?$/;
const MAP_LIMIT = 64;
const INLINE_LIMIT = 8;
const SQL_TYPES = new Set(['Sql', 'SqlFragment']);
export function builtinOf(
  expression: ts.Expression,
  env: ReadonlyMap<string, Binding>
): Builtin | null {
  const node = unwrap(expression);
  if (!ts.isIdentifier(node)) return null;
  const binding = env.get(node.text);
  return binding?.kind === 'builtin' ? binding.name : null;
}

function objectString(
  node: ts.ObjectLiteralExpression,
  name: string
): string | null {
  for (const property of node.properties) {
    if (!ts.isPropertyAssignment(property)) continue;
    const key = property.name;
    if (!ts.isIdentifier(key) && !ts.isStringLiteral(key)) continue;
    if (key.text !== name) continue;
    const value = unwrap(property.initializer);
    return ts.isStringLiteral(value) ? value.text : null;
  }
  return null;
}

function definedTable(node: ts.CallExpression): Value | null {
  const callee = unwrap(node.expression);
  if (!ts.isIdentifier(callee) || callee.text !== 'defineTable') return null;
  const [argument] = node.arguments;
  if (argument === undefined) return null;
  const object = unwrap(argument);
  if (!ts.isObjectLiteralExpression(object)) return null;
  const name = objectString(object, 'name');
  if (name === null || !IDENT_TEXT.test(name)) return null;
  return { kind: 'table', name };
}

function* mappedLiterals(mapper: Mapper, scope: Scope): Steps {
  const samples = loopValues(yield* valueOf(mapper.target, scope));
  if (samples === null || samples.length === 0 || samples.length > MAP_LIMIT)
    return null;
  const values: string[] = [];
  for (const sample of samples) {
    const inner = bound(scope, mapper.parameter, {
      kind: 'literal',
      value: sample,
    });
    const body = yield* bodyValue(mapper.callback.body, inner);
    const literals = literalsOf(body);
    const value = literals?.length === 1 ? literals[0] : undefined;
    if (value === undefined) return null;
    values.push(value);
  }
  return { kind: 'literals', values };
}

function* calleeScope(
  node: ts.CallExpression,
  fn: FunctionNode,
  path: string,
  scope: Scope
): Generator<Request, Scope, Value | null> {
  const env = new Map(scope.host.modules.facts(path)?.env ?? scope.env);
  const callee: Scope = {
    host: scope.host,
    env,
    loops: new Map(),
    engine: scope.engine,
    path,
    frame: `${scope.frame}>${scope.path}:${String(node.pos)}`,
    inlined: [...scope.inlined, node.expression.getText()],
  };
  for (const [index, parameter] of fn.parameters.entries()) {
    if (!ts.isIdentifier(parameter.name)) continue;
    const passed = node.arguments[index];
    const argument = passed ?? parameter.initializer;
    const from = passed === undefined ? callee : scope;
    const value =
      argument === undefined ? null : yield* valueOf(argument, from);
    if (value === null) env.delete(parameter.name.text);
    else env.set(parameter.name.text, value);
  }
  return callee;
}

function declaresSql(fn: FunctionNode): boolean {
  const type = fn.type;
  if (type === undefined || !ts.isTypeReferenceNode(type)) return false;
  return SQL_TYPES.has(type.typeName.getText());
}

function* inlined(node: ts.CallExpression, scope: Scope): Steps {
  const callee = unwrap(node.expression);
  if (!ts.isIdentifier(callee)) return null;
  if (
    scope.inlined.includes(callee.text) ||
    scope.inlined.length >= INLINE_LIMIT
  )
    return null;
  const found = scope.host.modules.functionByName(scope.path, callee.text);
  const body = found?.fn.body;
  if (found === null || body === undefined) return null;
  if (!declaresSql(found.fn) && !buildsSql(body, true)) return null;
  const inner = yield* calleeScope(node, found.fn, found.path, scope);
  return yield* bodyValue(body, inner);
}

function rawValue(
  name: 'raw' | 'unsafe',
  literals: readonly string[] | null,
  engine: boolean
): Value {
  const rule = name === 'raw' ? 'sql-raw' : 'sql-unsafe';
  if (literals === null || literals.length === 0)
    return bad(
      rule,
      `${name}() argument is not static SQL text. Use ident() or idents() for names.`
    );
  if (engine) return statements(...literals);
  return bad(
    rule,
    `${name}() builds SQL from a string. Use ident() or idents() for names, and keep engine SQL in an engine-boundary file.`
  );
}

function identValue(
  name: 'ident' | 'idents',
  resolved: Value | null,
  engine: boolean
): Value {
  const literals = literalsOf(resolved);
  const named = literals?.every((value) => IDENT_TEXT.test(value)) === true;
  if (engine && !named) return statements('dynamic_name');
  if (resolved?.kind === 'bad') return resolved;
  if (literals === null)
    return bad(
      'sql-dynamic-ident',
      `${name}() argument is not a static identifier`
    );
  if (literals.length === 0 || !named)
    return bad(
      'sql-dynamic-ident',
      `${name}() only accepts static identifiers`
    );
  return statements(...(name === 'idents' ? [literals.join(', ')] : literals));
}

function* dynamicName(
  node: ts.CallExpression,
  name: 'ident' | 'idents' | 'raw' | 'unsafe',
  scope: Scope
): Steps {
  const [argument] = node.arguments;
  if (argument === undefined)
    return bad('sql-dynamic-ident', `${name}() needs an argument`);
  const resolved = yield* valueOf(argument, scope);
  if (name === 'raw' || name === 'unsafe')
    return rawValue(name, literalsOf(resolved), scope.engine);
  return identValue(name, resolved, scope.engine);
}

function* callSteps(node: ts.CallExpression, scope: Scope): Steps {
  const mapper = mapperOf(node);
  if (mapper !== null) {
    const mapped =
      (yield* mappedLiterals(mapper, scope)) ??
      (yield* representative(mapper, scope));
    if (mapped !== null) return mapped;
  }
  const builtin = builtinOf(node.expression, scope.env);
  if (builtin === 'empty') return statements('');
  if (builtin === 'join' || builtin === 'bulk')
    return yield* listSteps(node, builtin, scope);
  if (builtin === null || builtin === 'sql') return yield* inlined(node, scope);
  return yield* dynamicName(node, builtin, scope);
}

export function callEval(node: ts.CallExpression, scope: Scope): Eval {
  const defined = definedTable(node);
  return defined === null ? callSteps(node, scope) : settled(defined);
}
