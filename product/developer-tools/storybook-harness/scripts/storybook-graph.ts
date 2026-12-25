import { posix } from 'node:path';
import { boundedWalk } from '@pkgs/async-root-shared-ts/bounded-iteration';
import {
  readWorkspaces,
  workspaceCategory,
  workspaceTier,
} from '@pkgs/fs-server-ts/workspaces';
import { isFeaturePackage } from '@pkgs/ui-quality-shared-ts/component-packages';
import ts from 'typescript';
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

export function affectedStories(
  changes: readonly string[],
  reached: ReadonlyMap<string, readonly string[]>
): string[] {
  const affected = new Set<string>();
  for (const file of changes) {
    const owner = storyWorkspaceOf(file);
    if (
      !file.endsWith('.stories.tsx') &&
      (owner === undefined ||
        !isFeaturePackage({ name: owner.name, tier: workspaceTier(owner) }) ||
        workspaceCategory(owner) !== 'client' ||
        !file.startsWith(owner.path + '/src/') ||
        !/\.tsx?$/.test(file))
    )
      return [];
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
  '@pkgs/ui-root-harness-ts',
  '@pkgs/chess-board-root-harness-ts',
  '@pkgs/ui-testing-root-shared-ts',
  '@pkgs/ui-testing-solid-dom-client-ts',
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
