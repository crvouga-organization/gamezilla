import ts from 'typescript';
import { unwindBounded } from './bounded-walk';
import { type Declaration, references } from './sql-lexical';

export type Composable = {
  readonly node: ts.Node;
  readonly origins: readonly ts.Node[];
};

const PROOF_LIMIT = 256;

type IsSqlTag = (tag: ts.Expression) => boolean;

function interpolated(node: ts.Node, isSqlTag: IsSqlTag): boolean {
  let found = false;
  unwindBounded<ts.Node>(node, (current) => {
    if (ts.isStatement(current) || ts.isFunctionLike(current)) return undefined;
    if (ts.isTemplateSpan(current)) {
      const tagged = current.parent.parent;
      found = ts.isTaggedTemplateExpression(tagged) && isSqlTag(tagged.tag);
    }
    return found ? undefined : current.parent;
  });
  return found;
}

function passesThrough(node: ts.Node): boolean {
  const parent = node.parent;
  if (ts.isConditionalExpression(parent)) return parent.condition !== node;
  return (
    ts.isParenthesizedExpression(parent) ||
    ts.isAsExpression(parent) ||
    ts.isSatisfiesExpression(parent) ||
    ts.isNonNullExpression(parent)
  );
}

function functionDeclarationOf(fn: ts.Node): Declaration | null {
  if (ts.isFunctionDeclaration(fn)) return fn;
  const parent = fn.parent;
  return ts.isVariableDeclaration(parent) ? parent : null;
}

function ownerOf(expression: ts.Node): Declaration | null {
  const node = unwindBounded<ts.Node>(expression, (current) =>
    passesThrough(current) ? current.parent : undefined
  );
  const parent = node.parent;
  if (ts.isVariableDeclaration(parent)) return parent;
  if (ts.isArrowFunction(parent) && parent.body === node)
    return functionDeclarationOf(parent);
  if (!ts.isReturnStatement(parent)) return null;
  const fn = unwindBounded<ts.Node>(parent, (current) =>
    ts.isFunctionLike(current) ? undefined : current.parent
  );
  return ts.isFunctionLike(fn) ? functionDeclarationOf(fn) : null;
}

function exported(declaration: Declaration): boolean {
  const holder = ts.isVariableDeclaration(declaration)
    ? declaration.parent.parent
    : declaration;
  if (!ts.canHaveModifiers(holder)) return false;
  return (
    ts
      .getModifiers(holder)
      ?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ===
    true
  );
}

function isFunctionValue(declaration: Declaration): boolean {
  if (ts.isFunctionDeclaration(declaration)) return true;
  if (!ts.isVariableDeclaration(declaration)) return false;
  const value = declaration.initializer;
  return (
    value !== undefined &&
    (ts.isArrowFunction(value) || ts.isFunctionExpression(value))
  );
}

function resultOf(use: ts.Identifier, called: boolean): ts.Node | null {
  if (!called) return use;
  const call = use.parent;
  return ts.isCallExpression(call) && call.expression === use ? call : null;
}

function dependencies(
  declaration: Declaration,
  isSqlTag: IsSqlTag
): readonly Declaration[] | null {
  const uses = references(declaration);
  if (uses.length === 0 || exported(declaration)) return null;
  const called = isFunctionValue(declaration);
  const found: Declaration[] = [];
  for (const use of uses) {
    const result = resultOf(use, called);
    if (result === null) return null;
    if (interpolated(result, isSqlTag)) continue;
    const owner = ownerOf(result);
    if (owner === null) return null;
    found.push(owner);
  }
  return found;
}

function compositionOnly(node: ts.Node, isSqlTag: IsSqlTag): boolean {
  const first = ownerOf(node);
  if (first === null) return false;
  const pending = [first];
  const seen = new Set<Declaration>();
  for (let step = 0; step < PROOF_LIMIT; step++) {
    const declaration = pending.pop();
    if (declaration === undefined) return true;
    if (seen.has(declaration)) continue;
    seen.add(declaration);
    const next = dependencies(declaration, isSqlTag);
    if (next === null) return false;
    pending.push(...next);
  }
  return false;
}

export function standaloneStatements<Item extends Composable>(
  items: readonly Item[],
  isSqlTag: (item: Item, tag: ts.Expression) => boolean
): readonly Item[] {
  const composed = new Set(
    items.flatMap((item) =>
      item.origins.filter((origin) => origin !== item.node)
    )
  );
  return items.filter(
    (item) =>
      !composed.has(item.node) ||
      !compositionOnly(item.node, (tag) => isSqlTag(item, tag))
  );
}
