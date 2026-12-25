import { walkSyntaxTree } from '@platform/workspace-cli-harness/source-imports';
import ts from 'typescript';

type Callback =
  | ts.ArrowFunction
  | ts.FunctionExpression
  | ts.FunctionDeclaration;

function callback(node: ts.Node | undefined): node is Callback {
  return (
    !!node &&
    (ts.isArrowFunction(node) ||
      ts.isFunctionExpression(node) ||
      ts.isFunctionDeclaration(node))
  );
}
function reads(body: ts.Node, name: string): boolean {
  let read = false;
  walkSyntaxTree(body, (node) => {
    if (!ts.isIdentifier(node) || node.text !== name) return;
    const { parent } = node;
    if (
      (ts.isPropertyAccessExpression(parent) ||
        ts.isPropertyAssignment(parent)) &&
      parent.name === node
    )
      return;
    read = true;
  });
  return read;
}

function parameter(fn: Callback, index: number) {
  const rest = fn.parameters.findIndex((p) => p.dotDotDotToken !== undefined);
  const spread = rest >= 0 && index >= rest;
  let binding = fn.parameters[spread ? rest : index]?.name;
  if (binding && spread && ts.isArrayBindingPattern(binding)) {
    const slot = binding.elements[index - rest];
    if (!slot || ts.isOmittedExpression(slot)) return undefined;
    binding = slot.name;
  }
  return binding;
}

function unused(fn: Callback, index: number): boolean {
  if (!fn.body) return false;
  const binding = parameter(fn, index);
  if (!binding) return true;
  return ts.isIdentifier(binding) && !reads(fn.body, binding.text);
}

function callbacks(root: ts.SourceFile) {
  const named = new Map<string, Callback>();
  for (const node of root.statements) {
    if (ts.isFunctionDeclaration(node) && node.name)
      named.set(node.name.text, node);
    if (!ts.isVariableStatement(node)) continue;
    for (const { name, initializer } of node.declarationList.declarations) {
      if (ts.isIdentifier(name) && callback(initializer))
        named.set(name.text, initializer);
    }
  }
  return named;
}

function step(node: ts.Node, named: ReadonlyMap<string, Callback>) {
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return;
  if (!['Given', 'When', 'Then', 'Step'].includes(node.expression.text)) return;
  const [expression, cb] = node.arguments;
  if (!expression || !ts.isStringLiteralLike(expression) || !cb) return;
  const fn = ts.isIdentifier(cb) ? named.get(cb.text) : cb;
  return callback(fn) ? { fn, pattern: expression.text } : undefined;
}

export function captureProblems(file: string, source: string): string[] {
  const root = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const problems: string[] = [];
  const named = callbacks(root);
  walkSyntaxTree(root, (node) => {
    const matched = step(node, named);
    if (!matched) return;
    const captures = matched.pattern.match(/\{[^{}]*\}/g) ?? [];
    captures.forEach((type, i) => {
      if (unused(matched.fn, i + 1))
        problems.push(
          `${file}:${root.getLineAndCharacterOfPosition(node.getStart()).line + 1} unused step parameter ${i + 1} ${type} in "${matched.pattern}"`
        );
    });
  });
  return problems;
}
