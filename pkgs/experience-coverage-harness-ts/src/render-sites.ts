import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { boundedWalk } from '@pkgs/async-root-shared-ts/bounded-iteration';
import ts from 'typescript';

export type RenderSite = {
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly component: string;
  readonly owner: string;
};

const DRAWN =
  /^@pkgs\/(?:[a-z]+-)*(?:ui|board|semantic|companion|sensory|design-system|recovery|records|shell)(?:-[a-z]+)*-client-ts\//;

function drawnImports(file: ts.SourceFile): ReadonlySet<string> {
  const names = new Set<string>();
  for (const node of file.statements.filter(ts.isImportDeclaration)) {
    const clause = node.importClause;
    if (!ts.isStringLiteral(node.moduleSpecifier) || !clause) continue;
    if (clause.isTypeOnly || !DRAWN.test(node.moduleSpecifier.text)) continue;
    const bindings = clause.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const item of bindings.elements)
      if (!item.isTypeOnly) names.add(item.name.text);
  }
  return names;
}

function declaredName(node: ts.Node): string | undefined {
  if (ts.isFunctionDeclaration(node)) return node.name?.text;
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name))
    return node.name.text;
  return undefined;
}

const MAX_DEPTH = 512;
const MAX_NODES = 1_000_000;

function ownerOf(node: ts.Node): string {
  let owner = 'module';
  let current: ts.Node | undefined = node.parent;
  for (let depth = 0; depth < MAX_DEPTH && current !== undefined; depth++) {
    owner = declaredName(current) ?? owner;
    current = current.parent;
  }
  return owner;
}

function childrenOf(node: ts.Node): readonly ts.Node[] {
  const children: ts.Node[] = [];
  ts.forEachChild(node, (child) => {
    children.push(child);
  });
  return children;
}

export function renderSites(path: string, text: string): readonly RenderSite[] {
  const file = ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const drawn = drawnImports(file);
  const sites: RenderSite[] = [];
  const visit = (node: ts.Node): void => {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      ts.isIdentifier(node.tagName) &&
      drawn.has(node.tagName.text)
    ) {
      const at = file.getLineAndCharacterOfPosition(
        node.tagName.getStart(file)
      );
      sites.push({
        path,
        line: at.line + 1,
        column: at.character + 1,
        component: node.tagName.text,
        owner: ownerOf(node),
      });
    }
  };
  const walked = boundedWalk([file], childrenOf, visit, MAX_NODES);
  assert.ok(walked.complete, 'a source file must fit the render site walk');
  return sites;
}
