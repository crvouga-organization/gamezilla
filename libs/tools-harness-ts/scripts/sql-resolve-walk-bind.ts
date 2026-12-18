import ts from 'typescript';
import { isFixtureSqlPath } from './sql-boundary';
import { evalExpr } from './sql-resolve-eval';
import { resolveSpecifier } from './sql-resolve-load';
import type { Session } from './sql-resolve-session';
import { childNodes, makeIssue } from './sql-resolve-session';
import { isPrimitiveArrayType } from './sql-resolve-shape';
import type { Binding, FileFacts } from './sql-resolve-types';
import { DRIVERS, EMPTY_LOOPS, STEP_LIMIT } from './sql-resolve-types';
import { storedBinding } from './sql-resolve-value';
import type { WalkFrame } from './sql-resolve-walk-frame';
import { enterFrame } from './sql-resolve-walk-frame';
import { isFixtureDdl } from './sql-resolve-walk-notes';

export type DeferredImport = {
  readonly node: ts.ImportSpecifier;
  readonly kind: 'raw' | 'unsafe';
  readonly local: string;
};

type ImportBind = {
  readonly engine: boolean;
  readonly env: Map<string, Binding>;
  readonly deferred: DeferredImport[];
};

type UseCounts = { calls: number; other: number; ddlCalls: number };

type UseHit = {
  readonly node: ts.Node;
  readonly shadowed: boolean;
  readonly local: string;
  readonly env: ReadonlyMap<string, Binding>;
};

export function bindFileImports(
  session: Session,
  file: FileFacts,
  engine: boolean,
  env: Map<string, Binding>
): DeferredImport[] {
  const deferred: DeferredImport[] = [];
  const bind: ImportBind = { engine, env, deferred };
  for (const statement of file.source.statements)
    bindImportStatement(session, file, statement, bind);
  return deferred;
}

function bindImportStatement(
  session: Session,
  file: FileFacts,
  statement: ts.Statement,
  bind: ImportBind
): void {
  if (!ts.isImportDeclaration(statement)) return;
  if (!ts.isStringLiteral(statement.moduleSpecifier)) return;
  noteDriver(session, file, statement, bind.engine);
  const clause = statement.importClause;
  if (clause === undefined || clause.isTypeOnly) return;
  const imported = importedFacts(
    session,
    file.path,
    statement.moduleSpecifier.text
  );
  if (imported === null) return;
  bindClause(clause, imported, bind);
}

function noteDriver(
  session: Session,
  file: FileFacts,
  statement: ts.ImportDeclaration,
  engine: boolean
): void {
  if (!ts.isStringLiteral(statement.moduleSpecifier)) return;
  const spec = statement.moduleSpecifier.text;
  if (engine || !DRIVERS.has(spec)) return;
  session.issues.push(
    makeIssue(
      { path: file.path, source: file.source, node: statement },
      'sql-direct-driver',
      `imports ${spec}. Application SQL goes through SqlClient and the sql tag.`
    )
  );
}

function importedFacts(
  session: Session,
  path: string,
  spec: string
): FileFacts | null {
  const resolved = resolveSpecifier(session, path, spec);
  if (resolved === null) return null;
  return session.facts.get(resolved) ?? null;
}

function bindClause(
  clause: ts.ImportClause,
  imported: FileFacts,
  bind: ImportBind
): void {
  if (clause.name !== undefined) {
    const binding = imported.exports.get('default');
    if (binding !== undefined) bind.env.set(clause.name.text, binding);
  }
  const named = clause.namedBindings;
  if (named === undefined || !ts.isNamedImports(named)) return;
  for (const element of named.elements) bindElement(element, imported, bind);
}

function bindElement(
  element: ts.ImportSpecifier,
  imported: FileFacts,
  bind: ImportBind
): void {
  if (element.isTypeOnly) return;
  const binding = imported.exports.get(
    element.propertyName?.text ?? element.name.text
  );
  if (binding === undefined) return;
  bind.env.set(element.name.text, binding);
  if (!bind.engine && (binding.kind === 'raw' || binding.kind === 'unsafe')) {
    bind.deferred.push({
      node: element,
      kind: binding.kind,
      local: element.name.text,
    });
  }
}

export function seedTopLevel(
  session: Session,
  source: ts.SourceFile,
  env: Map<string, Binding>,
  engine: boolean
): void {
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations)
      seedDecl(session, declaration, env, engine);
  }
}

function seedDecl(
  session: Session,
  declaration: ts.VariableDeclaration,
  env: Map<string, Binding>,
  engine: boolean
): void {
  if (
    !ts.isIdentifier(declaration.name) ||
    declaration.initializer === undefined
  )
    return;
  const resolved = evalExpr(session, declaration.initializer, {
    env,
    loops: EMPTY_LOOPS,
    engine,
  });
  const stored = resolved === null ? null : storedBinding(resolved);
  if (stored !== null) env.set(declaration.name.text, stored);
  else if (isPrimitiveArrayType(declaration.type))
    env.set(declaration.name.text, { kind: 'value' });
}

export function reportRawImports(
  session: Session,
  file: { readonly path: string; readonly source: ts.SourceFile },
  env: ReadonlyMap<string, Binding>,
  imported: readonly DeferredImport[]
): void {
  for (const item of imported) {
    if (fixtureImportAllowed(session, file, item, env)) continue;
    session.issues.push(
      makeIssue(
        { path: file.path, source: file.source, node: item.node },
        item.kind === 'raw' ? 'sql-raw' : 'sql-unsafe',
        `imports ${item.kind}(). Use ident(), idents(), join(), or bulk(). Engine SQL stays in an engine-boundary file.`
      )
    );
  }
}

function fixtureImportAllowed(
  session: Session,
  file: { readonly path: string; readonly source: ts.SourceFile },
  item: DeferredImport,
  env: ReadonlyMap<string, Binding>
): boolean {
  if (!isFixtureSqlPath(file.path)) return false;
  const uses = bindingUses(session, file.source, item.local, env);
  if (item.kind === 'unsafe') return uses.calls === 0 && uses.other === 0;
  return uses.other === 0 && uses.calls > 0 && uses.calls === uses.ddlCalls;
}

function bindingUses(
  session: Session,
  source: ts.SourceFile,
  local: string,
  env: ReadonlyMap<string, Binding>
): UseCounts {
  const counts: UseCounts = { calls: 0, other: 0, ddlCalls: 0 };
  const pending: { node: ts.Node; shadowed: boolean }[] = [
    { node: source, shadowed: false },
  ];
  for (let steps = 0; steps < STEP_LIMIT; steps += 1) {
    if (pending.length === 0) return counts;
    const frame = pending.pop();
    if (frame === undefined) return counts;
    const shadowed = frame.shadowed || shadowsName(frame.node, local);
    noteBindingUse(session, { node: frame.node, shadowed, local, env }, counts);
    pushUseChildren(pending, frame.node, shadowed);
  }
  counts.other += 1;
  return counts;
}

function pushUseChildren(
  pending: { node: ts.Node; shadowed: boolean }[],
  node: ts.Node,
  shadowed: boolean
): void {
  const children = childNodes(node);
  for (let index = children.length - 1; index >= 0; index -= 1) {
    const child = children[index];
    if (child !== undefined) pending.push({ node: child, shadowed });
  }
}

function noteBindingUse(
  session: Session,
  hit: UseHit,
  counts: UseCounts
): void {
  if (hit.shadowed || !ts.isIdentifier(hit.node) || hit.node.text !== hit.local)
    return;
  if (
    ts.isImportSpecifier(hit.node.parent) &&
    hit.node.parent.name === hit.node
  )
    return;
  if (
    !ts.isCallExpression(hit.node.parent) ||
    hit.node.parent.expression !== hit.node
  ) {
    counts.other += 1;
    return;
  }
  counts.calls += 1;
  if (isFixtureDdl(session, ddlFrame(hit.node.parent))) counts.ddlCalls += 1;
}

function ddlFrame(node: ts.CallExpression): WalkFrame {
  const source = node.getSourceFile();
  return enterFrame({
    node,
    path: source.fileName,
    source,
    env: new Map(),
    loops: new Map(),
    engine: false,
  });
}

function shadowsName(node: ts.Node, local: string): boolean {
  if (!isShadowFunction(node)) return false;
  return node.parameters.some(
    (parameter) =>
      ts.isIdentifier(parameter.name) && parameter.name.text === local
  );
}

function isShadowFunction(
  node: ts.Node
): node is
  | ts.FunctionDeclaration
  | ts.FunctionExpression
  | ts.ArrowFunction
  | ts.MethodDeclaration
  | ts.ConstructorDeclaration {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node)
  );
}
