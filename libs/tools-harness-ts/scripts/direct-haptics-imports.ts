import ts from 'typescript';
import { walkSyntaxTree } from './source-imports';

const HAPTICS_SHARED_MODULE =
  /^@pkgs\/device-shared-ts\/(haptics|haptic-policy)$/;
const HAPTICS_CLIENT_PACKAGE = /^@pkgs\/device-client-ts\//;
const HAPTICS_CLIENT_NAMES: ReadonlySet<string> = new Set([
  'useHaptics',
  'useOptionalHaptics',
  'HapticsProvider',
  'wallWebHaptics',
  'HapticsPreferenceProvider',
  'useOptionalHapticsPreference',
  'useHapticsControlState',
]);

function hasOnlyTypeNamedImports(clause: ts.ImportClause): boolean {
  const named = clause.namedBindings;
  return (
    named !== undefined &&
    ts.isNamedImports(named) &&
    named.elements.length > 0 &&
    named.elements.every((element) => element.isTypeOnly)
  );
}

function importsDirectHaptics(declaration: ts.ImportDeclaration): boolean {
  const from = ts.isStringLiteral(declaration.moduleSpecifier)
    ? declaration.moduleSpecifier.text
    : '';
  const clause = declaration.importClause;
  if (clause === undefined || clause.isTypeOnly) return false;
  if (HAPTICS_SHARED_MODULE.test(from)) {
    return !hasOnlyTypeNamedImports(clause);
  }
  if (!HAPTICS_CLIENT_PACKAGE.test(from)) return false;
  const named = clause.namedBindings;
  if (named === undefined || !ts.isNamedImports(named)) return false;
  return named.elements.some(
    (element) =>
      !element.isTypeOnly &&
      HAPTICS_CLIENT_NAMES.has((element.propertyName ?? element.name).text)
  );
}

export function directHapticsImports(
  source: ts.SourceFile
): readonly ts.Node[] {
  const hits: ts.Node[] = [];
  walkSyntaxTree(source, (node) => {
    if (ts.isImportDeclaration(node) && importsDirectHaptics(node))
      hits.push(node);
  });
  return hits;
}
