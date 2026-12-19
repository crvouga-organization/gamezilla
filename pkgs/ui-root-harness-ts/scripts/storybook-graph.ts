// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { boundedWalk } from '@pkgs/async-root-shared-ts/bounded-iteration';
import ts from 'typescript';
import { componentModule, resolveComponentImport } from './storybook-source';

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function componentTargets(root: string, files: readonly string[]) {
  const targets = new Map<string, string>();
  for (const file of files) {
    if (
      !/^[^/]+\/[^/]+-client-ts\/package\.json$/.test(
        file.slice(root.length + 1)
      )
    )
      continue;
    const pkg: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (
      !record(pkg) ||
      typeof pkg['name'] !== 'string' ||
      !record(pkg['exports'])
    )
      continue;
    for (const [name, path] of Object.entries(pkg['exports'])) {
      if (typeof path !== 'string' || !path.startsWith('./')) continue;
      targets.set(
        pkg['name'] + name.slice(1),
        posix.join(posix.dirname(file.slice(root.length + 1)), path)
      );
    }
  }
  return targets;
}

export function moduleId(path: string): string {
  const plain = path.replace(/\.[cm]?tsx?$/, '');
  return (
    componentModule(plain) ??
    plain.replace(/^(pkgs|libs)\/([^/]+-client-ts)\/src\//, '@$1/$2/')
  );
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

// An empty list asks the quality runner for a full sweep. Never narrow a
// mixed change if even one dependency is missing from the current graph.
export function affectedStories(
  changes: readonly string[],
  reached: ReadonlyMap<string, readonly string[]>
): string[] {
  const affected = new Set<string>();
  for (const file of changes) {
    if (
      !file.endsWith('.stories.tsx') &&
      !/^libs\/[^/]+-client-ts\/src\/.+\.tsx?$/.test(file)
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

export function testingEntrypoint(
  path: string,
  name: string,
  targets: ReadonlyMap<string, string>
): boolean {
  return (
    /^pkgs\/(?:[^/]+-harness-ts|ui-testing-[^/]+-ts)\//.test(path) &&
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
