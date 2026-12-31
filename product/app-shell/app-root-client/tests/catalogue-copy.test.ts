import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { boundedWalk } from '@platform/async-shared/bounded-iteration';
import ts from 'typescript';

const copyField =
  /^(?:title|subtitle|summary|caption|description|label|accessibleName|aria-label|aria-description|aria-valuetext|alt|placeholder|hint|explanation|message|text|children|pendingLabel|emptyLabel|tooltip|helperText)$/;
const words = /\p{L}/u;

function isCopy(node: ts.Node): boolean {
  return (
    (ts.isJsxText(node) ||
      ts.isStringLiteralLike(node) ||
      ts.isTemplateLiteralToken(node)) &&
    words.test(node.text)
  );
}

function visibleParts(
  node: ts.Node,
  bindings: ReadonlyMap<string, ts.Expression>
): readonly ts.Node[] {
  if (ts.isIdentifier(node)) {
    const value = bindings.get(node.text);
    return value ? [value] : [];
  }
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression))
    return [node.expression];
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node))
    return [node.expression];
  return expressionParts(node);
}

function expressionParts(node: ts.Node): readonly ts.Node[] {
  if (ts.isJsxExpression(node)) return node.expression ? [node.expression] : [];
  if (ts.isConditionalExpression(node)) return [node.whenTrue, node.whenFalse];
  if (ts.isBinaryExpression(node)) {
    return node.operatorToken.kind === ts.SyntaxKind.PlusToken
      ? [node.left, node.right]
      : [node.right];
  }
  if (ts.isArrowFunction(node)) return [node.body];
  if (ts.isParenthesizedExpression(node)) return [node.expression];
  if (ts.isTemplateExpression(node))
    return [node.head, ...node.templateSpans.map((span) => span.literal)];
  return [];
}

function children(node: ts.Node): ts.Node[] {
  if (
    ts.isJsxElement(node) &&
    /^(Trans|Plural|Select|SelectOrdinal)$/.test(
      node.openingElement.tagName.getText()
    )
  )
    return [];
  const result: ts.Node[] = [];
  ts.forEachChild(node, (child) => {
    result.push(child);
  });
  return result;
}

function copyRoot(node: ts.Node): ts.Node | undefined {
  if (ts.isJsxText(node)) return node;
  if (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent)) return node;
  if (
    (ts.isJsxAttribute(node) || ts.isPropertyAssignment(node)) &&
    copyField.test(node.name.getText().replace(/['"]/g, ''))
  )
    return node.initializer;
  return undefined;
}

function uncatalogued(path: string, contents: string): string[] {
  const file = ts.createSourceFile(
    path,
    contents,
    ts.ScriptTarget.Latest,
    true
  );
  const literals = new Set<ts.Node>();
  const bindings = new Map<string, ts.Expression>();
  const roots: ts.Node[] = [];
  const limit = 4 * contents.length + 4;
  const scan = boundedWalk<ts.Node>(
    [file],
    children,
    (node) => {
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer
      )
        bindings.set(node.name.text, node.initializer);
      const copy = copyRoot(node);
      if (copy) roots.push(copy);
    },
    limit
  );
  const visible = boundedWalk(
    roots,
    (node) => visibleParts(node, bindings),
    (node) => {
      if (isCopy(node)) literals.add(node);
    },
    limit
  );
  if (!scan.complete || !visible.complete)
    throw new Error(`Incomplete copy check in ${path}`);
  return [...literals].map(
    (node) =>
      `${path}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${node.getText(file).trim()}`
  );
}

function outsideCatalogue(): string[] {
  const paths = new Bun.Glob('src/**/*.{ts,tsx}').scanSync({
    cwd: resolve(import.meta.dir, '..'),
  });
  return [...paths]
    .flatMap((path) =>
      /\.(?:stories|example|test|d)\.tsx?$/.test(path)
        ? []
        : uncatalogued(
            path,
            readFileSync(resolve(import.meta.dir, '..', path), 'utf8')
          )
    )
    .sort();
}

test('the package adds no raw labels, including accessible names and conditional copy', () => {
  const existing = [
    'Spaces',
    'Search',
    'Notifications',
    'Profile',
    'Settings',
    'Performance',
    'About',
    'Account',
    'Billing',
    'Usage',
    'Sync',
    'Connection status',
    'Client SQL',
    'Client events',
  ];
  const raw = outsideCatalogue();
  expect(raw.map((line) => line.replace(/:\d+ /, ' ')).sort()).toEqual(
    existing.map((label) => `src/app-commands.tsx '${label}'`).sort()
  );
  const sample = `const disconnected = "No connection";
    const help = () => online ? t\`Close\` : "Retry";
    <Entry hint={help()} title={online ? t\`Ready\` : disconnected} aria-label="Open" description={\`Try \${n} times\`}>Hello<Trans>Allowed</Trans></Entry>`;
  expect(uncatalogued('example.tsx', sample)).toHaveLength(6);
});
