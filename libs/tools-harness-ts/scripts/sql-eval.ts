import ts from 'typescript';
import {
  appended,
  composedFrom,
  concatenate,
  distinct,
  fragment,
  guarded,
  statements,
} from './sql-alternatives';
import {
  type Eval,
  type Request,
  type Scope,
  type Steps,
  valueOf,
} from './sql-eval-base';
import { builtinOf, callEval, IDENT_TEXT } from './sql-eval-calls';
import { returnsSteps } from './sql-eval-returns';
import { declarationKey, guardKey, isMutated, unwrap } from './sql-lexical';
import { drive, settled } from './sql-machine';
import {
  type Alternative,
  isScalar,
  literalsOf,
  MIXED,
  opaque,
  SCALAR,
  type Value,
} from './sql-value';

const EVALUATION_LIMIT = 500_000;
const SCALAR_KINDS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.NumericLiteral,
  ts.SyntaxKind.TrueKeyword,
  ts.SyntaxKind.FalseKeyword,
  ts.SyntaxKind.NullKeyword,
]);

function identifierValue(node: ts.Identifier, scope: Scope): Value | null {
  const loop = scope.loops.get(node.text);
  if (loop !== undefined) return { kind: 'literals', values: loop };
  const binding = scope.env.get(node.text);
  if (binding === undefined) return node.text === 'undefined' ? SCALAR : null;
  if (binding.kind !== 'builtin') return binding;
  return binding.name === 'empty' ? statements('') : null;
}

function constantValue(node: ts.Expression, scope: Scope): Value | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    return { kind: 'literal', value: node.text };
  if (SCALAR_KINDS.has(node.kind)) return SCALAR;
  return ts.isIdentifier(node) ? identifierValue(node, scope) : null;
}

function* stringSteps(node: ts.TemplateExpression, scope: Scope): Steps {
  let text = node.head.text;
  for (const span of node.templateSpans) {
    const value = yield* valueOf(span.expression, scope);
    if (value?.kind !== 'literal') return SCALAR;
    text += value.value + span.literal.text;
  }
  return { kind: 'literal', value: text };
}

function* collectionSteps(
  node: ts.ArrayLiteralExpression,
  scope: Scope
): Steps {
  const owner = node.parent;
  if (ts.isVariableDeclaration(owner) && isMutated(owner)) return null;
  const strings: string[] = [];
  const tables: string[] = [];
  for (const element of node.elements) {
    const expression = ts.isSpreadElement(element)
      ? element.expression
      : element;
    const value = yield* valueOf(expression, scope);
    const literals = literalsOf(value);
    if (literals !== null) strings.push(...literals);
    else if (value?.kind === 'table') tables.push(value.name);
    else if (value?.kind === 'tables') tables.push(...value.names);
    else return null;
  }
  if (tables.length === 0) return { kind: 'literals', values: strings };
  return strings.length > 0 ? null : { kind: 'tables', names: tables };
}

function* nameSteps(node: ts.PropertyAccessExpression, scope: Scope): Steps {
  const object = yield* valueOf(node.expression, scope);
  if (object?.kind === 'table') return { kind: 'literal', value: object.name };
  const literals = literalsOf(object);
  const named = literals?.every((value) => IDENT_TEXT.test(value)) === true;
  return named ? object : null;
}

function branches(
  condition: ts.Expression,
  whenTrue: readonly Alternative[],
  whenFalse: readonly Alternative[],
  scope: Scope
): Value {
  const guard = guardKey(condition);
  if (guard === null)
    return { kind: 'sqls', sqls: distinct([...whenTrue, ...whenFalse]) };
  const key = `${scope.frame}|${guard.key}`;
  return {
    kind: 'sqls',
    sqls: distinct([
      ...guarded(whenTrue, key, guard.expected),
      ...guarded(whenFalse, key, !guard.expected),
    ]),
  };
}

function isNullish(node: ts.Expression): boolean {
  const value = unwrap(node);
  if (value.kind === ts.SyntaxKind.NullKeyword) return true;
  return ts.isIdentifier(value) && value.text === 'undefined';
}

function optional(
  node: ts.ConditionalExpression,
  value: Value,
  side: 'whenTrue' | 'whenFalse'
): readonly Alternative[] | null {
  if (value.kind === 'sqls') return value.sqls;
  const owner = node.parent;
  if (!isNullish(node[side]) || !ts.isVariableDeclaration(owner)) return null;
  return [{ ...fragment('?'), missing: true }];
}

function narrowed(
  alternatives: readonly Alternative[],
  node: ts.ConditionalExpression,
  scope: Scope
): readonly Alternative[] {
  const owner = node.parent;
  if (!ts.isVariableDeclaration(owner)) return alternatives;
  if (!alternatives.some((item) => item.missing === true)) return alternatives;
  const name = `${scope.frame}|${declarationKey(owner)}`;
  const present = alternatives.filter((item) => item.missing !== true);
  const absent = alternatives.filter((item) => item.missing === true);
  return [
    ...guarded(guarded(present, name, true), `${name}=null`, false),
    ...guarded(guarded(absent, name, false), `${name}=null`, true),
  ];
}

function fragmentBranches(
  node: ts.ConditionalExpression,
  whenTrue: Value,
  whenFalse: Value,
  scope: Scope
): Value | null {
  if (whenTrue.kind !== 'sqls' && whenFalse.kind !== 'sqls') return null;
  const left = optional(node, whenTrue, 'whenTrue');
  const right = optional(node, whenFalse, 'whenFalse');
  if (left === null || right === null) return null;
  const built = branches(node.condition, left, right, scope);
  if (built.kind !== 'sqls') return built;
  return { kind: 'sqls', sqls: narrowed(built.sqls, node, scope) };
}

function scalarBranches(whenTrue: Value, whenFalse: Value): Value {
  const left = literalsOf(whenTrue);
  const right = literalsOf(whenFalse);
  if (left !== null && right !== null)
    return { kind: 'literals', values: [...left, ...right] };
  return isScalar(whenTrue) && isScalar(whenFalse) ? SCALAR : opaque(MIXED);
}

function* decided(
  condition: ts.Expression,
  scope: Scope
): Generator<Request, boolean | null, Value | null> {
  const node = unwrap(condition);
  if (!ts.isBinaryExpression(node) || guardKey(node) === null) return null;
  if (!ts.isStringLiteral(node.right)) return null;
  const value = yield* valueOf(node.left, scope);
  if (value?.kind !== 'literal') return null;
  const equality =
    node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken;
  return (value.value === node.right.text) === equality;
}

function* conditionalSteps(
  node: ts.ConditionalExpression,
  scope: Scope
): Steps {
  const chosen = yield* decided(node.condition, scope);
  if (chosen !== null)
    return yield* valueOf(chosen ? node.whenTrue : node.whenFalse, scope);
  const whenTrue = yield* valueOf(node.whenTrue, scope);
  const whenFalse = yield* valueOf(node.whenFalse, scope);
  if (whenTrue === null || whenFalse === null) return null;
  if (whenTrue.kind === 'bad') return whenTrue;
  if (whenFalse.kind === 'bad') return whenFalse;
  return (
    fragmentBranches(node, whenTrue, whenFalse, scope) ??
    scalarBranches(whenTrue, whenFalse)
  );
}

function* templateSteps(
  node: ts.TaggedTemplateExpression,
  scope: Scope
): Steps {
  const { template } = node;
  if (ts.isNoSubstitutionTemplateLiteral(template))
    return {
      kind: 'sqls',
      sqls: composedFrom([fragment(template.text)], node),
    };
  let built: readonly Alternative[] = [fragment(template.head.text)];
  for (const span of template.templateSpans) {
    const value = yield* valueOf(span.expression, scope);
    if (value?.kind === 'bad') return value;
    const pieces = value?.kind === 'sqls' ? value.sqls : [fragment('?')];
    const next = concatenate(built, pieces);
    if (next === null)
      return opaque(
        'the statement has too many alternatives to check. Fix: split it.'
      );
    built = appended(next, span.literal.text);
  }
  return { kind: 'sqls', sqls: composedFrom(built, node) };
}

function compoundEval(node: ts.Expression, scope: Scope): Eval | null {
  if (ts.isCallExpression(node)) return callEval(node, scope);
  if (ts.isConditionalExpression(node)) return conditionalSteps(node, scope);
  if (ts.isTemplateExpression(node)) return stringSteps(node, scope);
  if (ts.isArrayLiteralExpression(node)) return collectionSteps(node, scope);
  if (ts.isPropertyAccessExpression(node) && node.name.text === 'name')
    return nameSteps(node, scope);
  if (!ts.isTaggedTemplateExpression(node)) return null;
  return builtinOf(node.tag, scope.env) === 'sql'
    ? templateSteps(node, scope)
    : null;
}

function evaluation(request: Request): Eval {
  if (request.kind === 'returns')
    return returnsSteps(request.body, request.scope);
  const node = unwrap(request.node);
  return (
    compoundEval(node, request.scope) ??
    settled(constantValue(node, request.scope))
  );
}

export function resolveValue(node: ts.Expression, scope: Scope): Value | null {
  return drive(
    { kind: 'expression', node, scope },
    evaluation,
    EVALUATION_LIMIT
  );
}
