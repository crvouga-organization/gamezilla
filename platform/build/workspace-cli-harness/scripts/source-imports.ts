import ts from 'typescript';

import { boundedTreeWalk, syntaxChildren } from './bounded-walk';

export { syntaxChildren } from './bounded-walk';
export function walkSyntaxTree(
  root: ts.Node,
  visit: (node: ts.Node) => void,
  children: (node: ts.Node) => readonly ts.Node[] = syntaxChildren
): void {
  boundedTreeWalk([root], children, visit);
}

export type SourceImport = {
  readonly specifier: string;
  readonly typeOnly: boolean;
};

type ImportExtractor = (node: ts.Node) => SourceImport | undefined;

function specifierImport(
  node: ts.Node | undefined,
  typeOnly = false
): SourceImport | undefined {
  if (node === undefined || !ts.isStringLiteralLike(node)) return undefined;
  return { specifier: node.text, typeOnly };
}

function allTypeOnly(
  elements: readonly { readonly isTypeOnly: boolean }[]
): boolean {
  return elements.length > 0 && elements.every((binding) => binding.isTypeOnly);
}

function importDeclarationImport(node: ts.Node): SourceImport | undefined {
  if (!ts.isImportDeclaration(node)) return undefined;
  const clause = node.importClause;
  const bindings = clause?.namedBindings;
  const typeOnly =
    clause?.isTypeOnly === true ||
    (clause?.name === undefined &&
      bindings !== undefined &&
      ts.isNamedImports(bindings) &&
      allTypeOnly(bindings.elements));
  return specifierImport(node.moduleSpecifier, typeOnly);
}

function exportDeclarationImport(node: ts.Node): SourceImport | undefined {
  if (!ts.isExportDeclaration(node)) return undefined;
  const exports = node.exportClause;
  const typeOnly =
    node.isTypeOnly ||
    (exports !== undefined &&
      ts.isNamedExports(exports) &&
      allTypeOnly(exports.elements));
  return specifierImport(node.moduleSpecifier, typeOnly);
}

function isDynamicOrRequireCall(node: ts.CallExpression): boolean {
  return (
    node.expression.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(node.expression) && node.expression.text === 'require')
  );
}

function callImport(node: ts.Node): SourceImport | undefined {
  if (!ts.isCallExpression(node) || !isDynamicOrRequireCall(node))
    return undefined;
  return specifierImport(node.arguments[0]);
}

function importEqualsImport(node: ts.Node): SourceImport | undefined {
  if (
    !ts.isImportEqualsDeclaration(node) ||
    !ts.isExternalModuleReference(node.moduleReference)
  )
    return undefined;
  return specifierImport(node.moduleReference.expression, node.isTypeOnly);
}

function importTypeImport(node: ts.Node): SourceImport | undefined {
  if (!ts.isImportTypeNode(node) || !ts.isLiteralTypeNode(node.argument))
    return undefined;
  return specifierImport(node.argument.literal, true);
}

const IMPORT_EXTRACTORS: readonly ImportExtractor[] = [
  importDeclarationImport,
  exportDeclarationImport,
  callImport,
  importEqualsImport,
  importTypeImport,
];

function importOf(node: ts.Node): SourceImport | undefined {
  for (const extract of IMPORT_EXTRACTORS) {
    const found = extract(node);
    if (found !== undefined) return found;
  }
  return undefined;
}

export function sourceImports(
  text: string,
  path = 'source.tsx'
): readonly SourceImport[] {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const imports: SourceImport[] = [];
  walkSyntaxTree(file, (node) => {
    const found = importOf(node);
    if (found !== undefined) imports.push(found);
  });
  return imports;
}
