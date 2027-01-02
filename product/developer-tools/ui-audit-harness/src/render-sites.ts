import { assert } from '@platform/assert-shared/singleton';
import { boundedWalk } from '@platform/async-shared/bounded-iteration';
import ts from 'typescript';

type SitePosition = { readonly line: number; readonly column: number };

export type RenderSite = SitePosition & {
  readonly path: string;
  readonly component: string;
  readonly owner: string;
  readonly translation?: SitePosition;
};

const DRAWN_PACKAGES = new Set([
  '@product/battleship-board-client',
  '@product/chess-board-client',
  '@product/collab-ui-client',
  '@platform/design-system-client',
  '@product/game-board-ui-client',
  '@product/game-companion-client',
  '@product/game-sensory-client',
  '@product/game-ui-client',
  '@product/hearts-board-client',
  '@product/quoridor-board-client',
  '@product/sokoban-board-client',
  '@product/space-setup-client',
  '@product/space-ui-client',
  '@platform/ui-catalog-client',
  '@platform/ui-devtools-client',
  '@platform/ui-evidence-client',
  '@product/ui-records-client',
  '@platform/ui-recovery-client',
  '@platform/ui-client',
  '@platform/ui-semantic-client',
  '@product/ui-shell-client',
  '@platform/ui-testing-solid-dom-client',
]);

function drawsUi(specifier: string): boolean {
  const end = specifier.indexOf('/', specifier.indexOf('/') + 1);
  return end !== -1 && DRAWN_PACKAGES.has(specifier.slice(0, end));
}

function drawnImports(file: ts.SourceFile): ReadonlySet<string> {
  const names = new Set<string>();
  for (const node of file.statements.filter(ts.isImportDeclaration)) {
    const clause = node.importClause;
    if (!ts.isStringLiteral(node.moduleSpecifier) || !clause) continue;
    if (clause.isTypeOnly || !drawsUi(node.moduleSpecifier.text)) continue;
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

function positionOf(file: ts.SourceFile, node: ts.Node): SitePosition {
  const at = file.getLineAndCharacterOfPosition(node.getStart(file));
  return { line: at.line + 1, column: at.character + 1 };
}

function translationOf(
  file: ts.SourceFile,
  node: ts.JsxOpeningElement | ts.JsxSelfClosingElement
): SitePosition | undefined {
  let current = ts.isJsxOpeningElement(node) ? node.parent.parent : node.parent;
  for (let depth = 0; depth < MAX_DEPTH && ts.isJsxElement(current); depth++) {
    if (current.openingElement.tagName.getText(file) === 'Trans')
      return positionOf(file, current);
    current = current.parent;
  }
  return undefined;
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
      const translation = translationOf(file, node);
      sites.push({
        path,
        ...positionOf(file, node),
        component: node.tagName.text,
        owner: ownerOf(node),
        ...(translation ? { translation } : {}),
      });
    }
  };
  const walked = boundedWalk([file], childrenOf, visit, MAX_NODES);
  assert.ok(walked.complete, 'a source file must fit the render site walk');
  return sites;
}
