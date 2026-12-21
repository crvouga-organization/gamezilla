import ts from 'typescript';

/** One place in product source that draws a design-system component. */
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

function ownerOf(node: ts.Node): string {
  let owner = 'module';
  let current: ts.Node | undefined = node.parent;
  while (current !== undefined) {
    owner = declaredName(current) ?? owner;
    current = current.parent;
  }
  return owner;
}

/** Every JSX tag in `text` whose component comes from a design-system package. */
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
    ts.forEachChild(node, visit);
  };
  visit(file);
  return sites;
}
