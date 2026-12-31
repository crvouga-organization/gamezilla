import { posix } from 'node:path';
import { boundedWalk } from '@platform/async-shared/bounded-iteration';
import {
  readWorkspaces,
  workspaceCategory,
  workspaceTier,
} from '@platform/fs-server/workspaces';
import ts from 'typescript';
import { previewAnnotations } from '../storybook/entrypoints';
import {
  componentModule,
  resolveComponentImport,
  storyWorkspaceOf,
} from './storybook-source';

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function componentTargets(root: string) {
  const targets = new Map<string, string>();
  for (const workspace of readWorkspaces(root)) {
    if (
      workspaceCategory(workspace) !== 'client' ||
      workspace.manifest['language'] !== 'typescript'
    )
      continue;
    const exports = workspace.manifest['exports'];
    if (!record(exports)) continue;
    for (const [name, path] of Object.entries(exports)) {
      if (typeof path !== 'string' || !path.startsWith('./')) continue;
      targets.set(
        workspace.name + name.slice(1),
        posix.join(workspace.path, path)
      );
    }
  }
  return targets;
}

export function moduleId(path: string): string {
  const plain = path.replace(/\.[cm]?tsx?$/, '');
  const module = componentModule(plain);
  if (module !== null) return module;
  const workspace = storyWorkspaceOf(plain);
  if (workspace === undefined || workspaceCategory(workspace) !== 'client')
    return plain;
  const prefix = workspace.path + '/src/';
  return plain.startsWith(prefix)
    ? workspace.name + '/' + plain.slice(prefix.length)
    : plain;
}

export function dependency(
  path: string,
  specifier: string,
  targets: ReadonlyMap<string, string>
): string {
  const target = targets.get(specifier);
  if (target !== undefined) return moduleId(target);
  if (specifier.startsWith('.'))
    return moduleId(posix.join(posix.dirname(path), specifier));
  return resolveComponentImport(path, specifier);
}

export function storyReachability(
  stories: readonly string[],
  edges: ReadonlyMap<string, ReadonlySet<string>>
): Map<string, string[]> {
  const reached = new Map<string, string[]>();
  for (const story of stories) {
    const pending = new Set([moduleId(story)]);
    for (const id of pending) {
      const paths = reached.get(id);
      if (paths) paths.push(story);
      else reached.set(id, [story]);
      for (const next of edges.get(id) ?? []) pending.add(next);
    }
  }
  return reached;
}

const STORYBOOK_PREVIEW =
  'product/developer-tools/storybook-harness/storybook/preview.tsx';

const PREVIEW_PARAMETERS: readonly (readonly [string, string])[] = [
  ['appRouter', 'apps/stack/src/storybook-preview.example.tsx'],
  ['productShell', 'apps/stack/src/storybook-preview.example.tsx'],
  [
    'catalogLesson',
    'product/game-catalog/game-plugins-client/src/game-menu-preview.example.tsx',
  ],
  [
    'spaceInGameChessExample',
    'product/games/chess/chess-board-client/src/chess-board/space-preview.example.tsx',
  ],
];

const STORYBOOK_GLOBAL_SERVERS = new Set([
  '@product/app-shell-vite-server',
  '@platform/vite-exports-server',
]);

const STORYBOOK_GLOBAL_HARNESSES = new Set([
  '@product/storybook-harness',
  '@product/ui-quality-harness',
  '@product/experience-coverage-harness',
  '@product/experience-harness',
]);

const STORYBOOK_GLOBAL_FILES = new Set([
  '.github/workflows/verify-ui-quality.yml',
  'apps/client/public/favicon.ico',
  ...previewAnnotations,
]);

export function reExports(ast: ts.SourceFile): string[] {
  const result: string[] = [];
  for (const node of ast.statements) {
    if (
      !ts.isExportDeclaration(node) ||
      node.isTypeOnly ||
      node.moduleSpecifier === undefined ||
      !ts.isStringLiteral(node.moduleSpecifier)
    )
      continue;
    if (
      node.exportClause !== undefined &&
      ts.isNamedExports(node.exportClause) &&
      node.exportClause.elements.every((spec) => spec.isTypeOnly)
    )
      continue;
    result.push(node.moduleSpecifier.text);
  }
  return result;
}

export function previewImpactTargets(path: string, text: string): string[] {
  if (!/\.(?:stories|example)\.tsx$/.test(path)) return [];
  const targets = new Set<string>();
  if (path.endsWith('.stories.tsx')) targets.add(moduleId(STORYBOOK_PREVIEW));
  for (const [token, annotation] of PREVIEW_PARAMETERS) {
    if (text.includes(token)) targets.add(moduleId(annotation));
  }
  return [...targets];
}

function isNonStorybookPath(file: string): boolean {
  return (
    file.includes('/tests/') ||
    /\.test\.[cm]?[jt]sx?$/.test(file) ||
    file.endsWith('.md') ||
    file.startsWith('docs/') ||
    file.includes('/specs/') ||
    file.startsWith('product/developer-tools/release-gate-harness/goal/') ||
    file.startsWith('.github/workflows/') ||
    file.startsWith('mise-tasks/')
  );
}

function isIgnoredNonStorybookFile(
  file: string,
  reached: ReadonlyMap<string, readonly string[]>
): boolean {
  if (STORYBOOK_GLOBAL_FILES.has(file)) return false;
  if (isNonStorybookPath(file)) return true;
  const owner = storyWorkspaceOf(file);
  if (owner === undefined) return false;
  if (
    workspaceTier(owner) === 'apps' ||
    owner.name === '@product/test-console-client' ||
    owner.path.startsWith('platform/testing/')
  )
    return !reached.has(moduleId(file));
  const category = workspaceCategory(owner);
  if (category === 'server') return !STORYBOOK_GLOBAL_SERVERS.has(owner.name);
  if (category === 'harness')
    return !STORYBOOK_GLOBAL_HARNESSES.has(owner.name);
  return false;
}

function isScopedStorybookFile(
  file: string,
  reached: ReadonlyMap<string, readonly string[]>
): boolean {
  if (STORYBOOK_GLOBAL_FILES.has(file)) return false;
  if (file.endsWith('.stories.tsx')) return true;
  const owner = storyWorkspaceOf(file);
  if (owner === undefined) return false;
  if (workspaceTier(owner) === 'apps') return reached.has(moduleId(file));
  return (
    workspaceCategory(owner) === 'client' &&
    file.startsWith(owner.path + '/src/') &&
    /(?:\.[cm]?tsx?|\.module\.css)$/.test(file)
  );
}

export function affectedStories(
  changes: readonly string[],
  reached: ReadonlyMap<string, readonly string[]>
): string[] {
  const affected = new Set<string>();
  for (const file of changes) {
    if (isIgnoredNonStorybookFile(file, reached)) continue;
    if (!isScopedStorybookFile(file, reached)) return [];
    const consumers = reached.get(moduleId(file));
    if (!consumers?.length) return [];
    for (const story of consumers) affected.add(story);
  }
  return [...affected];
}

type Binding = { name: string; module: string };

export function lazyImports(ast: ts.SourceFile): Binding[] {
  const result: Binding[] = [];
  if (!/\bimport\s*\(/.test(ast.text)) return result;
  function visit(node: ts.Node): void {
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      const first = node.arguments[0];
      if (first && ts.isStringLiteralLike(first))
        result.push({ name: '*', module: first.text });
    }
  }
  const outcome = boundedWalk<ts.Node>(
    [ast],
    (node) => {
      const children: ts.Node[] = [];
      ts.forEachChild(node, (child) => {
        children.push(child);
      });
      return children;
    },
    visit,
    1_000_000
  );
  if (!outcome.complete)
    throw new RangeError('Import syntax tree is too large');
  return result;
}

type ModuleSource = { path: string; ast: ts.SourceFile };

function namedForward(node: ts.Node): node is ts.ExportDeclaration & {
  moduleSpecifier: ts.StringLiteral;
  exportClause: ts.NamedExports;
} {
  return (
    ts.isExportDeclaration(node) &&
    !node.isTypeOnly &&
    node.moduleSpecifier !== undefined &&
    ts.isStringLiteral(node.moduleSpecifier) &&
    node.exportClause !== undefined &&
    ts.isNamedExports(node.exportClause)
  );
}

const TESTING_WORKSPACES = new Set([
  '@product/storybook-harness',
  '@product/chess-board-harness',
  '@platform/ui-testing-shared',
  '@platform/ui-testing-solid-dom-client',
]);

export function testingEntrypoint(
  path: string,
  name: string,
  targets: ReadonlyMap<string, string>
): boolean {
  const owner = storyWorkspaceOf(path);
  return (
    owner !== undefined &&
    ((workspaceTier(owner) === 'platform' &&
      workspaceCategory(owner) === 'harness') ||
      TESTING_WORKSPACES.has(owner.name)) &&
    name.includes('/testing/') &&
    targets.get(name)?.includes('/tests/') === true
  );
}

function addForwardedBindings(
  forwards: Map<string, Binding>,
  { path, ast }: ModuleSource,
  targets: ReadonlyMap<string, string>
): void {
  for (const node of ast.statements) {
    if (!namedForward(node)) continue;
    const module = dependency(path, node.moduleSpecifier.text, targets);
    for (const spec of node.exportClause.elements) {
      if (spec.isTypeOnly) continue;
      forwards.set(moduleId(path) + '#' + spec.name.text, {
        module,
        name: spec.propertyName?.text ?? spec.name.text,
      });
    }
  }
}

export function publicBindings(
  sources: readonly ModuleSource[],
  targets: ReadonlyMap<string, string>
) {
  const forwards = new Map<string, Binding>();
  for (const source of sources) addForwardedBindings(forwards, source, targets);
  return (path: string, binding: Binding): Binding => {
    let current = {
      name: binding.name,
      module: dependency(path, binding.module, targets),
    };
    for (let i = 0; i <= forwards.size; i++) {
      const next = forwards.get(current.module + '#' + current.name);
      if (!next) return current;
      current = next;
    }
    throw new Error(
      'Circular export of ' + binding.name + ' from ' + binding.module
    );
  };
}
