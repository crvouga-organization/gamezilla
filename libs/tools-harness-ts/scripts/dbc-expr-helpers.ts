import ts from 'typescript';

const MUTATING_METHODS: ReadonlySet<string> = new Set([
  'push',
  'pop',
  'shift',
  'unshift',
  'splice',
  'sort',
  'reverse',
  'fill',
  'copyWithin',
  'set',
  'delete',
  'clear',
  'add',
  'write',
  'send',
  'emit',
  'dispatch',
]);

export function unwrapParens(expr: ts.Expression): ts.Expression {
  let current = expr;
  for (let i = 0; i < 16; i++) {
    if (!ts.isParenthesizedExpression(current)) return current;
    current = current.expression;
  }
  return current;
}

export function normalizeText(node: ts.Node, file: ts.SourceFile): string {
  return node.getText(file).replaceAll(/\s+/g, ' ').trim();
}

function isAssignmentNode(node: ts.Node): boolean {
  return (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
    node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
  );
}

function isUpdateNode(node: ts.Node): boolean {
  if (!ts.isPrefixUnaryExpression(node) && !ts.isPostfixUnaryExpression(node)) {
    return false;
  }
  return (
    node.operator === ts.SyntaxKind.PlusPlusToken ||
    node.operator === ts.SyntaxKind.MinusMinusToken
  );
}

function singleNodeSideEffect(node: ts.Node): string | undefined {
  if (isAssignmentNode(node)) return 'assignment expression';
  if (isUpdateNode(node)) return 'increment/decrement mutation';
  if (ts.isDeleteExpression(node)) return 'delete expression';
  if (ts.isAwaitExpression(node)) return 'await expression';
  if (ts.isYieldExpression(node)) return 'yield expression';
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    MUTATING_METHODS.has(node.expression.name.text)
  ) {
    return `mutating call .${node.expression.name.text}()`;
  }
  return undefined;
}

export function hasSideEffect(root: ts.Node): string | undefined {
  if (ts.isArrowFunction(root) || ts.isFunctionExpression(root)) {
    return undefined;
  }
  const stack: ts.Node[] = [root];
  for (let step = 0; step < 2048; step++) {
    const node = stack.pop();
    if (node === undefined) return undefined;
    if (
      node !== root &&
      (ts.isArrowFunction(node) || ts.isFunctionExpression(node))
    ) {
      continue;
    }
    const reason = singleNodeSideEffect(node);
    if (reason !== undefined) return reason;
    ts.forEachChild(node, (child) => {
      stack.push(child);
    });
  }
  return undefined;
}

function isPositiveMathMax(node: ts.Expression): boolean {
  if (
    !ts.isCallExpression(node) ||
    !ts.isPropertyAccessExpression(node.expression)
  ) {
    return false;
  }
  if (
    !ts.isIdentifier(node.expression.expression) ||
    node.expression.expression.text !== 'Math' ||
    node.expression.name.text !== 'max'
  ) {
    return false;
  }
  return node.arguments.some(
    (arg) => ts.isNumericLiteral(arg) && Number(arg.text) > 0
  );
}

function isSimpleConstNonZero(expr: ts.Expression): boolean {
  let node = unwrapParens(expr);
  for (let i = 0; i < 4; i++) {
    if (
      ts.isPrefixUnaryExpression(node) &&
      (node.operator === ts.SyntaxKind.MinusToken ||
        node.operator === ts.SyntaxKind.PlusToken)
    ) {
      node = unwrapParens(node.operand);
      continue;
    }
    break;
  }
  if (ts.isNumericLiteral(node)) return Number(node.text) !== 0;
  if (ts.isBigIntLiteral(node)) return BigInt(node.text.slice(0, -1)) !== 0n;
  if (ts.isIdentifier(node) && /^[A-Z][A-Z0-9_]+$/.test(node.text)) return true;
  return isPositiveMathMax(node);
}

function isPositiveLiteral(expr: ts.Expression): boolean {
  return ts.isNumericLiteral(expr) && Number(expr.text) > 0;
}

export function isConstNonZeroExpr(expr: ts.Expression): boolean {
  const node = unwrapParens(expr);
  if (isSimpleConstNonZero(node)) return true;
  if (!ts.isBinaryExpression(node)) return false;
  const op = node.operatorToken.kind;
  if (
    op === ts.SyntaxKind.AsteriskToken ||
    op === ts.SyntaxKind.AsteriskAsteriskToken
  ) {
    return isSimpleConstNonZero(node.left) && isSimpleConstNonZero(node.right);
  }
  if (op === ts.SyntaxKind.BarBarToken) return isSimpleConstNonZero(node.right);
  return (
    op === ts.SyntaxKind.PlusToken &&
    (isPositiveLiteral(node.right) || isPositiveLiteral(node.left))
  );
}

export function isStaticBoundedLengthExpr(
  expr: ts.Expression,
  file: ts.SourceFile
): boolean {
  const node = unwrapParens(expr);
  if (ts.isNumericLiteral(node)) return Number(node.text) >= 0;
  const text = normalizeText(node, file);
  if (/^[A-Z][A-Z0-9_]+$/.test(text)) return true;
  if (/\.(?:length|size|byteLength)$/.test(text)) return true;
  return (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    ts.isIdentifier(node.expression.expression) &&
    node.expression.expression.text === 'Math' &&
    node.expression.name.text === 'min'
  );
}

export function escapeRegex(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
