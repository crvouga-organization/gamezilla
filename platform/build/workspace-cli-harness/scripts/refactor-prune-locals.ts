import ts from 'typescript';
import { walkAst } from './p10-walk';
import { applyEdits, type SpanEdit } from './refactor-shared';

const PURE_CONSTRUCTORS: ReadonlySet<string> = new Set([
  'Set',
  'Map',
  'RegExp',
]);
const MAX_PURE_NODES = 512;

function isSimplePureNode(node: ts.Node): boolean {
  return (
    ts.isStringLiteralLike(node) ||
    ts.isNumericLiteral(node) ||
    ts.isBigIntLiteral(node) ||
    node.kind === ts.SyntaxKind.TrueKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword ||
    node.kind === ts.SyntaxKind.NullKeyword ||
    ts.isIdentifier(node) ||
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node) ||
    ts.isRegularExpressionLiteral(node)
  );
}

function pushObjectProps(
  node: ts.ObjectLiteralExpression,
  stack: ts.Node[]
): boolean {
  for (const prop of node.properties) {
    if (ts.isPropertyAssignment(prop)) stack.push(prop.initializer);
    else if (ts.isSpreadAssignment(prop)) stack.push(prop.expression);
    else if (!ts.isShorthandPropertyAssignment(prop)) return false;
  }
  return true;
}

function pushCompositePure(node: ts.Node, stack: ts.Node[]): boolean {
  if (ts.isBinaryExpression(node)) {
    const k = node.operatorToken.kind;
    if (
      k >= ts.SyntaxKind.FirstAssignment &&
      k <= ts.SyntaxKind.LastAssignment
    ) {
      return false;
    }
    stack.push(node.left, node.right);
    return true;
  }
  if (ts.isConditionalExpression(node)) {
    stack.push(node.condition, node.whenTrue, node.whenFalse);
    return true;
  }
  if (
    ts.isNewExpression(node) &&
    ts.isIdentifier(node.expression) &&
    PURE_CONSTRUCTORS.has(node.expression.text)
  ) {
    stack.push(...(node.arguments ?? []));
    return true;
  }
  return false;
}

function pushPureChildren(node: ts.Node, stack: ts.Node[]): boolean {
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) {
    stack.push(node.expression);
    return true;
  }
  if (ts.isSatisfiesExpression(node) || ts.isPrefixUnaryExpression(node)) {
    stack.push(ts.isSatisfiesExpression(node) ? node.expression : node.operand);
    return true;
  }
  if (ts.isArrayLiteralExpression(node)) {
    stack.push(...node.elements);
    return true;
  }
  if (ts.isObjectLiteralExpression(node)) return pushObjectProps(node, stack);
  if (ts.isTemplateExpression(node)) {
    stack.push(...node.templateSpans.map((span) => span.expression));
    return true;
  }
  return pushCompositePure(node, stack);
}

export function isPureInitializer(expr: ts.Expression): boolean {
  const stack: ts.Node[] = [expr];
  for (let steps = 0; steps < MAX_PURE_NODES; steps += 1) {
    const node = stack.pop();
    if (node === undefined) return true;
    if (isSimplePureNode(node)) continue;
    if (!pushPureChildren(node, stack)) return false;
  }
  return false;
}

export type PruneResult =
  | {
      readonly ok: true;
      readonly text: string;
      readonly prunedLocals: number;
      readonly prunedImports: number;
    }
  | { readonly ok: false; readonly reason: string };

const MAX_PRUNE_PASSES = 16;

function statementDeleteEnd(text: string, end: number): number {
  let cursor = end;
  if (text[cursor] === '\r') cursor += 1;
  if (text[cursor] === '\n') cursor += 1;
  return cursor;
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  return ts.getModifiers(node)?.some((mod) => mod.kind === kind) === true;
}

function hasAnyExport(sf: ts.SourceFile): boolean {
  return sf.statements.some(
    (stmt) =>
      ts.isExportDeclaration(stmt) ||
      ts.isExportAssignment(stmt) ||
      hasModifier(stmt, ts.SyntaxKind.ExportKeyword)
  );
}

function isMemberNameNode(node: ts.Identifier, parent: ts.Node): boolean {
  return (
    (ts.isPropertyAccessExpression(parent) ||
      ts.isPropertyAssignment(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isMethodSignature(parent)) &&
    parent.name === node
  );
}

function isDeclNameNode(node: ts.Identifier, parent: ts.Node): boolean {
  return (
    (ts.isFunctionDeclaration(parent) ||
      ts.isClassDeclaration(parent) ||
      ts.isTypeAliasDeclaration(parent) ||
      ts.isInterfaceDeclaration(parent) ||
      ts.isVariableDeclaration(parent)) &&
    parent.name === node
  );
}

function isPropertyOrDeclName(node: ts.Identifier): boolean {
  const parent = node.parent;
  return isMemberNameNode(node, parent) || isDeclNameNode(node, parent);
}

function isRefIdentifier(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isImportSpecifier(parent)) return false;
  if (ts.isImportClause(parent) || ts.isNamespaceImport(parent)) return false;
  if (ts.isExportSpecifier(parent)) {
    return parent.propertyName === undefined || parent.propertyName === node;
  }
  return !isPropertyOrDeclName(node);
}

function buildStatementRefs(
  sf: ts.SourceFile
): ReadonlyMap<string, ReadonlySet<number>> {
  const refs = new Map<string, Set<number>>();
  for (let i = 0; i < sf.statements.length; i += 1) {
    const stmt = sf.statements[i];
    if (stmt === undefined) continue;
    walkAst(stmt, {
      enter: (node) => {
        if (!ts.isIdentifier(node) || !isRefIdentifier(node)) return;
        const set = refs.get(node.text) ?? new Set<number>();
        set.add(i);
        refs.set(node.text, set);
      },
      exit: () => undefined,
    });
  }
  return refs;
}

function isUsedOutside(
  refs: ReadonlyMap<string, ReadonlySet<number>>,
  name: string,
  ownIndex: number
): boolean {
  const seen = refs.get(name);
  if (seen === undefined) return false;
  for (const idx of seen) {
    if (idx !== ownIndex) return true;
  }
  return false;
}

function deleteEdit(sf: ts.SourceFile, stmt: ts.Statement): SpanEdit {
  return {
    start: stmt.getStart(sf),
    end: statementDeleteEnd(sf.text, stmt.getEnd()),
    replacement: '',
  };
}

function buildImportReplacement(
  stmt: ts.ImportDeclaration,
  sf: ts.SourceFile,
  keepDefault: string | undefined,
  keepNamed: readonly string[]
): string {
  const prefix =
    stmt.importClause?.isTypeOnly === true ? 'import type ' : 'import ';
  const parts: string[] = [];
  if (keepDefault !== undefined) parts.push(keepDefault);
  if (keepNamed.length > 0) parts.push(`{ ${keepNamed.join(', ')} }`);
  return `${prefix}${parts.join(', ')} from ${stmt.moduleSpecifier.getText(sf)};`;
}

function filterNamedBindings(
  bindings: ts.NamedImports | undefined,
  index: number,
  sf: ts.SourceFile,
  refs: ReadonlyMap<string, ReadonlySet<number>>
): { readonly keep: readonly string[]; readonly pruned: number } {
  if (bindings === undefined) return { keep: [], pruned: 0 };
  const keep: string[] = [];
  let pruned = 0;
  for (const el of bindings.elements) {
    if (isUsedOutside(refs, el.name.text, index)) keep.push(el.getText(sf));
    else pruned += 1;
  }
  return { keep, pruned };
}

function finalizeImportEdit(
  stmt: ts.ImportDeclaration,
  sf: ts.SourceFile,
  defaultInfo: { readonly keep?: string | undefined; readonly pruned: number },
  named: { readonly keep: readonly string[]; readonly pruned: number }
): { readonly edit?: SpanEdit; readonly pruned: number } {
  const pruned = defaultInfo.pruned + named.pruned;
  if (pruned === 0) return { pruned: 0 };
  if (defaultInfo.keep === undefined && named.keep.length === 0) {
    return { edit: deleteEdit(sf, stmt), pruned };
  }
  if (stmt.attributes !== undefined) return { pruned: 0 };
  return {
    edit: {
      start: stmt.getStart(sf),
      end: stmt.getEnd(),
      replacement: buildImportReplacement(
        stmt,
        sf,
        defaultInfo.keep,
        named.keep
      ),
    },
    pruned,
  };
}

function planImportEdit(
  stmt: ts.ImportDeclaration,
  index: number,
  sf: ts.SourceFile,
  refs: ReadonlyMap<string, ReadonlySet<number>>
): { readonly edit?: SpanEdit; readonly pruned: number } {
  const clause = stmt.importClause;
  if (clause === undefined) return { pruned: 0 };
  const keepDefault =
    clause.name !== undefined && isUsedOutside(refs, clause.name.text, index)
      ? clause.name.text
      : undefined;
  const defaultPruned =
    clause.name !== undefined && keepDefault === undefined ? 1 : 0;
  const bindings = clause.namedBindings;
  if (bindings !== undefined && ts.isNamespaceImport(bindings)) {
    const used = isUsedOutside(refs, bindings.name.text, index);
    return !used && keepDefault === undefined
      ? { edit: deleteEdit(sf, stmt), pruned: defaultPruned + 1 }
      : { pruned: 0 };
  }
  const named = filterNamedBindings(bindings, index, sf, refs);
  return finalizeImportEdit(
    stmt,
    sf,
    { keep: keepDefault, pruned: defaultPruned },
    named
  );
}

function isPrunableNamedDecl(
  stmt: ts.Statement
): stmt is
  | ts.FunctionDeclaration
  | ts.ClassDeclaration
  | ts.TypeAliasDeclaration
  | ts.InterfaceDeclaration {
  return (
    ts.isFunctionDeclaration(stmt) ||
    ts.isClassDeclaration(stmt) ||
    ts.isTypeAliasDeclaration(stmt) ||
    ts.isInterfaceDeclaration(stmt)
  );
}

function variableDeclarationOutcome(
  stmt: ts.VariableStatement,
  index: number,
  sf: ts.SourceFile,
  refs: ReadonlyMap<string, ReadonlySet<number>>
): { readonly edit?: SpanEdit; readonly abort?: string } {
  const decls = stmt.declarationList.declarations;
  const decl = decls.length === 1 ? decls[0] : undefined;
  if (decl === undefined || !ts.isIdentifier(decl.name)) return {};
  if (isUsedOutside(refs, decl.name.text, index)) return {};
  if (decl.initializer !== undefined && isPureInitializer(decl.initializer)) {
    return { edit: deleteEdit(sf, stmt) };
  }
  return { abort: `non-pure-dead-local:${decl.name.text}` };
}

function localDeclarationOutcome(
  stmt: ts.Statement,
  index: number,
  sf: ts.SourceFile,
  refs: ReadonlyMap<string, ReadonlySet<number>>
): { readonly edit?: SpanEdit; readonly abort?: string } {
  if (
    hasModifier(stmt, ts.SyntaxKind.ExportKeyword) ||
    hasModifier(stmt, ts.SyntaxKind.DeclareKeyword)
  ) {
    return {};
  }
  if (isPrunableNamedDecl(stmt)) {
    const name = stmt.name?.text;
    if (name === undefined || isUsedOutside(refs, name, index)) return {};
    return { edit: deleteEdit(sf, stmt) };
  }
  return ts.isVariableStatement(stmt)
    ? variableDeclarationOutcome(stmt, index, sf, refs)
    : {};
}

function runPrunePass(
  file: string,
  text: string
):
  | {
      readonly ok: true;
      readonly text: string;
      readonly locals: number;
      readonly imports: number;
    }
  | { readonly ok: false; readonly reason: string } {
  const kind = file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    kind
  );
  const refs = buildStatementRefs(sf);
  const edits: SpanEdit[] = [];
  let locals = 0;
  let imports = 0;
  for (let i = 0; i < sf.statements.length; i += 1) {
    const stmt = sf.statements[i];
    if (stmt === undefined) continue;
    if (ts.isImportDeclaration(stmt)) {
      const imp = planImportEdit(stmt, i, sf, refs);
      if (imp.edit !== undefined) {
        edits.push(imp.edit);
        imports += imp.pruned;
      }
      continue;
    }
    const local = localDeclarationOutcome(stmt, i, sf, refs);
    if (local.abort !== undefined) return { ok: false, reason: local.abort };
    if (local.edit !== undefined) {
      edits.push(local.edit);
      locals += 1;
    }
  }
  return {
    ok: true,
    text: edits.length === 0 ? text : applyEdits(text, edits),
    locals,
    imports,
  };
}

export function pruneDeadLocalsAndImports(
  file: string,
  text: string
): PruneResult {
  const kind = file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const initial = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    kind
  );
  if (!hasAnyExport(initial)) {
    return { ok: false, reason: 'would-empty-module' };
  }
  let current = text;
  let prunedLocals = 0;
  let prunedImports = 0;
  for (let pass = 0; pass < MAX_PRUNE_PASSES; pass += 1) {
    const step = runPrunePass(file, current);
    if (!step.ok) return step;
    prunedLocals += step.locals;
    prunedImports += step.imports;
    if (step.text === current) break;
    current = step.text;
  }
  return { ok: true, text: current, prunedLocals, prunedImports };
}
