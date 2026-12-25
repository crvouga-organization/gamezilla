import { walkSyntax } from '@platform/workspace-cli-harness/bounded-walk';
import ts from 'typescript';

const RAW_RUN =
  /^@(?:pkgs\/harness-root-shared-ts|platform\/test-runtime-shared)\/(?:run|run-types|define-system)$/;

function startsRun(node: ts.Node): boolean {
  if (!ts.isCallExpression(node)) return false;
  const [options] = node.arguments;
  if (
    !options ||
    !ts.isObjectLiteralExpression(options) ||
    !options.properties.some(
      (p) =>
        p.name &&
        (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) &&
        p.name.text === 'seed'
    )
  )
    return false;
  const callee = node.expression;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text === 'run';
  if (ts.isElementAccessExpression(callee)) {
    const key = callee.argumentExpression;
    return ts.isStringLiteral(key) && key.text === 'run';
  }
  return false;
}

export function bindingExecutionProblems(path: string, text: string): string[] {
  if (!text.includes('run') && !text.includes('define-system')) return [];
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest);
  const problems: string[] = [];
  walkSyntax(source, (node) => {
    if (
      (ts.isImportDeclaration(node) &&
        ts.isStringLiteral(node.moduleSpecifier) &&
        RAW_RUN.test(node.moduleSpecifier.text)) ||
      startsRun(node)
    ) {
      const { line } = source.getLineAndCharacterOfPosition(
        node.getStart(source)
      );
      problems.push(
        `${path}:${String(line + 1)}: open the shared scenario target from step bindings so invariants, recovery and replay run together`
      );
    }
  });
  return problems;
}
