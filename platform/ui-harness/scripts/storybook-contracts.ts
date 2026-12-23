import { posix } from 'node:path';
import { slashPath } from '@platform/os-shared/slash-path';
import ts from 'typescript';
import { imports, source } from './storybook-source';

const MAX_WRAPPERS = 64;

type Wrapper =
  | ts.SatisfiesExpression
  | ts.AsExpression
  | ts.ParenthesizedExpression;

function isWrapper(node: ts.Expression): node is Wrapper {
  return (
    ts.isSatisfiesExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isParenthesizedExpression(node)
  );
}

function object(
  node: ts.Expression | undefined
): ts.ObjectLiteralExpression | undefined {
  let current = node;
  for (let depth = 0; depth < MAX_WRAPPERS && current; depth++) {
    if (ts.isObjectLiteralExpression(current)) return current;
    if (!isWrapper(current)) return undefined;
    current = current.expression;
  }
  return undefined;
}

function namedExports(node: ts.ExportDeclaration): string[] {
  if (node.isTypeOnly) return [];
  if (!node.exportClause || !ts.isNamedExports(node.exportClause))
    throw new Error('CSF stories must use explicit named exports');
  return node.exportClause.elements
    .filter((item) => !item.isTypeOnly && item.name.text !== 'default')
    .map((item) => item.name.text);
}

export function storyExports(ast: ts.SourceFile): string[] {
  return ast.statements.flatMap((node) => {
    if (ts.isExportDeclaration(node)) return namedExports(node);
    if (!ts.isVariableStatement(node) && !ts.isFunctionDeclaration(node))
      return [];
    const modifiers = ts.getModifiers(node)?.map((modifier) => modifier.kind);
    if (
      !modifiers?.includes(ts.SyntaxKind.ExportKeyword) ||
      modifiers.includes(ts.SyntaxKind.DefaultKeyword) ||
      modifiers.includes(ts.SyntaxKind.DeclareKeyword)
    )
      return [];
    if (ts.isFunctionDeclaration(node))
      return node.name && node.body ? [node.name.text] : [];
    return node.declarationList.declarations.map((declaration) => {
      if (!ts.isIdentifier(declaration.name))
        throw new Error('CSF stories must use named identifiers');
      return declaration.name.text;
    });
  });
}

type StoryFile = { path: string; exports: readonly string[] };
export type IndexedStory = {
  id: string;
  type: string;
  title: string;
  importPath: string;
  name: string;
  exportName?: unknown;
};
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIndexedStory(value: unknown): value is IndexedStory {
  return (
    isRecord(value) &&
    typeof value['id'] === 'string' &&
    (value['type'] === 'story' || value['type'] === 'docs') &&
    typeof value['title'] === 'string' &&
    typeof value['importPath'] === 'string' &&
    typeof value['name'] === 'string'
  );
}

export function indexedStoryEntries(
  parsed: unknown,
  harness: string
): IndexedStory[] {
  if (!isRecord(parsed) || !isRecord(parsed['entries']))
    throw new TypeError('Storybook index has no entries object');
  const entries: IndexedStory[] = [];
  for (const [id, value] of Object.entries(parsed['entries'])) {
    if (!isIndexedStory(value) || !id.trim() || value.id !== id)
      throw new TypeError(
        `Storybook index has a malformed story entry for ${id}`
      );
    if (value.type === 'docs') continue;
    entries.push({
      ...value,
      importPath: posix.join(harness, slashPath(value.importPath)),
    });
  }
  return entries;
}

function expectedStories(contracts: readonly StoryFile[]) {
  const errors: string[] = [];
  const missing = new Map<string, Set<string>>();
  if (!contracts.length) errors.push('No CSF story files found');
  for (const file of contracts) {
    const expected = new Set(file.exports);
    if (
      !expected.size ||
      expected.size !== file.exports.length ||
      missing.has(file.path)
    )
      errors.push(`${file.path}: missing or duplicate CSF story exports`);
    missing.set(file.path, expected);
  }
  return { errors, missing };
}

export function storyExportErrors(
  contracts: readonly StoryFile[],
  indexed: readonly Pick<IndexedStory, 'importPath' | 'exportName'>[]
): string[] {
  const { errors, missing } = expectedStories(contracts);
  for (const { importPath, exportName } of indexed) {
    if (typeof exportName !== 'string' || !exportName.trim())
      errors.push(`${importPath}: missing Storybook exportName`);
    else if (!missing.get(importPath)?.delete(exportName))
      errors.push(
        `${importPath}: unexpected or duplicate indexed story ${exportName}`
      );
  }
  for (const [path, names] of missing) {
    if (names.size)
      errors.push(`${path}: missing indexed stories: ${[...names].join(', ')}`);
  }
  return errors;
}

export function storyContract(path: string): {
  component: { name: string; module: string } | undefined;
  exports: string[];
} {
  const ast = source(path);
  const defaultExport = ast.statements.find(ts.isExportAssignment);
  let expression = defaultExport?.expression;
  if (expression && ts.isIdentifier(expression)) {
    const name = expression.text;
    expression = ast.statements
      .filter(ts.isVariableStatement)
      .flatMap((node) => [...node.declarationList.declarations])
      .find(
        (node) => ts.isIdentifier(node.name) && node.name.text === name
      )?.initializer;
  }
  const component = object(expression)?.properties.find(
    (node) =>
      ts.isPropertyAssignment(node) && node.name.getText(ast) === 'component'
  );
  const binding =
    component && ts.isPropertyAssignment(component)
      ? component.initializer.getText(ast)
      : undefined;
  const declarations = ast.statements.filter(ts.isImportDeclaration);
  let production: { name: string; module: string } | undefined;
  for (const declaration of declarations) {
    const bindings = declaration.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    const item = bindings.elements.find((entry) => entry.name.text === binding);
    if (!item || !ts.isStringLiteral(declaration.moduleSpecifier)) continue;
    const module = declaration.moduleSpecifier.text;
    production = imports(ast).find(
      (entry) =>
        entry.module === module &&
        entry.name === (item.propertyName?.text ?? item.name.text)
    );
  }
  return { component: production, exports: storyExports(ast) };
}
