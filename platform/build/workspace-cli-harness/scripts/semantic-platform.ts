import {
  OBSERVATION_FIELDS,
  OBSERVATION_SUBJECTS,
} from '@platform/ui-shared/component-id';
import ts from 'typescript';
import { sourceOwner } from './workspace-model';

export type Report = (node: ts.Node, kind: string, detail: string) => void;

export function testDriver(path: string) {
  const pkg = sourceOwner(path);
  return (
    !!pkg &&
    pkg.tier !== 'apps' &&
    (pkg.layer === 'harness' ||
      pkg.name.split('/')[1]?.startsWith('ui-testing-') === true)
  );
}

function onlyDataImports(node: ts.Node) {
  if (ts.isImportTypeNode(node)) return true;
  if (!ts.isImportDeclaration(node)) return false;
  const clause = node.importClause;
  if (clause?.isTypeOnly) return true;
  const bindings = clause?.namedBindings;
  if (clause?.name || !bindings || !ts.isNamedImports(bindings)) return false;
  return bindings.elements.every(
    (e) => e.isTypeOnly || (e.propertyName ?? e.name).text === 'mergeProps'
  );
}

export function webRenderer(node: ts.Node, specifier: string) {
  if (specifier === '@solidjs/web') return !onlyDataImports(node);
  return /^(?:@solidjs\/web\/|solid-js\/(?:web|h|html|jsx-runtime|jsx-dev-runtime)(?:\/|$)|react(?:-dom)?(?:\/|$)|preact(?:\/|$)|vue(?:\/|$)|lit(?:-html)?(?:\/|$)|@linaria\/|goober(?:\/|$)|@emotion\/|@material-ui\/|@mantine\/|@unocss\/|@motionone\/|gsap(?:\/|$))/.test(
    specifier
  );
}

export function constantText(
  expr: ts.Expression | undefined
): string | undefined {
  if (!expr) return undefined;
  if (ts.isStringLiteralLike(expr)) return expr.text;
  const pieces = [expr];
  let result = '';
  for (let i = 0; i < 32 && pieces.length > 0; i++) {
    const part = pieces.pop();
    if (!part) return undefined;
    if (ts.isStringLiteralLike(part)) result += part.text;
    else if (
      ts.isBinaryExpression(part) &&
      part.operatorToken.kind === ts.SyntaxKind.PlusToken
    )
      pieces.push(part.right, part.left);
    else return undefined;
  }
  return pieces.length ? undefined : result;
}

export function propertyKey(node: ts.Node): string | undefined {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node))
    return constantText(node.argumentExpression);
  return undefined;
}

function assigned(node: ts.Node) {
  const parent = node.parent;
  return (
    ts.isBinaryExpression(parent) &&
    parent.left === node &&
    parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
    parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment
  );
}

const WRITABLE =
  /^(?:style|cssText|className|innerHTML|outerHTML|adoptedStyleSheets)$/;
const ASSIGN_STYLE =
  /^(?:style|class|className|classList|cssText|innerHTML|outerHTML|adoptedStyleSheets)$/;
const IMPERATIVE =
  /^(?:animate|showModal|createElement|createElementNS|insertRule|insertAdjacentHTML|startViewTransition|attachShadow|createContextualFragment|insertAdjacentElement|addRule|showPopover|togglePopover|requestFullscreen|setHTML|setHTMLUnsafe|parseHTMLUnsafe)$/;

function writesPaint(node: ts.Node, key: string): boolean {
  if (WRITABLE.test(key) && assigned(node)) return true;
  if (key === 'classList') {
    const method = propertyKey(node.parent);
    return method !== 'contains' && !ts.isForOfStatement(node.parent);
  }
  return key === 'style' && exposesStyle(node);
}

function exposesStyle(node: ts.Node) {
  const parent = node.parent;
  if (
    ts.isPropertyAccessExpression(parent) ||
    ts.isElementAccessExpression(parent)
  )
    return (
      assigned(parent) ||
      /^(?:setProperty|removeProperty|setPropertyValue)$/.test(
        propertyKey(parent) ?? ''
      )
    );
  return (
    (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) ||
    ts.isSpreadAssignment(parent) ||
    (ts.isCallExpression(parent) && propertyKey(parent.expression) === 'assign')
  );
}

function mediaQuery(node: ts.Node) {
  const parent = node.parent;
  if (!ts.isCallExpression(parent) || parent.expression !== node) return true;
  const query = constantText(parent.arguments[0]);
  return (
    query !== '(display-mode: standalone)' &&
    query !== '(prefers-reduced-motion: reduce)'
  );
}

function inputProbe(node: ts.Node) {
  const file = node.getSourceFile();
  if (testDriver(file.fileName)) return true;
  if (file.fileName.endsWith('.checks.ts')) return true;
  return (
    /\.(?:example|stories)\.[cm]?[jt]sx?$/.test(file.fileName) &&
    file.statements.some(
      (statement) =>
        ts.isImportDeclaration(statement) &&
        ts.isStringLiteral(statement.moduleSpecifier) &&
        statement.moduleSpecifier.text === 'storybook/test'
    )
  );
}

function viewportDecision(node: ts.Node) {
  const parent = node.parent;
  if (node.getSourceFile().fileName.endsWith('x')) return true;
  if (ts.isPropertyAssignment(parent)) return false;
  return !(
    ts.isCallExpression(parent) &&
    ts.isIdentifier(parent.expression) &&
    parent.expression.text === 'String' &&
    ts.isTemplateSpan(parent.parent)
  );
}

const PUSH_WORKER =
  'product/app-shell/app-shell-vite-server/src/offline-worker.js';

function raisesAppWindow(node: ts.Node, key: string) {
  return key === 'focus' && node.getSourceFile().fileName === PUSH_WORKER;
}

function browserControl(node: ts.Node, key: string) {
  if (IMPERATIVE.test(key)) return true;
  if (raisesAppWindow(node, key)) return false;
  if (
    !/^(?:focus|blur|scrollIntoView|scrollTo|scrollBy|matchMedia|innerWidth|innerHeight|visualViewport)$/.test(
      key
    )
  )
    return false;
  if (inputProbe(node)) return false;
  if (key === 'matchMedia') return mediaQuery(node);
  if (/^(?:innerWidth|innerHeight|visualViewport)$/.test(key))
    return viewportDecision(node);
  return ts.isCallExpression(node.parent) && node.parent.expression === node;
}

function capturesRenderer(node: ts.Node) {
  if (!ts.isBindingElement(node)) return false;
  const key = node.propertyName ?? node.name;
  if (ts.isComputedPropertyName(key)) {
    const value = constantText(key.expression) ?? '';
    return (
      IMPERATIVE.test(value) ||
      ASSIGN_STYLE.test(value) ||
      value === 'matchMedia'
    );
  }
  if (!ts.isIdentifier(key) && !ts.isStringLiteralLike(key)) return false;
  return (
    IMPERATIVE.test(key.text) ||
    /^(?:classList|matchMedia|cssText|adoptedStyleSheets)$/.test(key.text)
  );
}

export function platformAccess(
  node: ts.Node,
  key: string | undefined,
  report: Report
) {
  if (!key && computedGlobal(node))
    report(node, 'indirect-renderer', node.getText());
  if (key && (writesPaint(node, key) || browserControl(node, key)))
    report(node, 'render-write', key);
  if (capturesRenderer(node)) report(node, 'indirect-renderer', node.getText());
  if (bareMediaQuery(node)) report(node, 'indirect-renderer', node.getText());
}

function hasStyles(node: ts.Expression) {
  return (
    ts.isObjectLiteralExpression(node) &&
    node.properties.some((property) => {
      if (!property.name) return false;
      const name = property.name;
      if (ts.isIdentifier(name) || ts.isStringLiteralLike(name))
        return ASSIGN_STYLE.test(name.text);
      return (
        ts.isComputedPropertyName(name) &&
        ASSIGN_STYLE.test(constantText(name.expression) ?? '')
      );
    })
  );
}

export function reflectiveWrite(
  node: ts.CallExpression,
  method: string,
  report: Report
) {
  if (
    !ts.isPropertyAccessExpression(node.expression) &&
    !ts.isElementAccessExpression(node.expression)
  )
    return;
  const owner = node.expression.expression;
  if (!ts.isIdentifier(owner)) return;
  const key = constantText(node.arguments[1]) ?? '';
  if (owner.text === 'Object' && writesObject(node, method, key))
    report(node, 'render-write', method);
  if (
    owner.text === 'Reflect' &&
    /^(?:get|set|defineProperty)$/.test(method) &&
    reflectiveAccess(key)
  )
    report(node, 'render-write', key);
}

function writesObject(node: ts.CallExpression, method: string, key: string) {
  if (method === 'defineProperty') return ASSIGN_STYLE.test(key);
  return (
    /^(?:assign|defineProperties)$/.test(method) &&
    node.arguments.slice(1).some(hasStyles)
  );
}

export function spatialValue(prop: ts.JsxAttribute): boolean {
  const init = prop.initializer;
  if (init && ts.isStringLiteral(init))
    return /^[a-z][a-z0-9-]*:\d+:[\w,:-]+$/i.test(init.text);
  if (!init || !ts.isJsxExpression(init) || !init.expression) return false;
  const value = init.expression;
  if (constantText(value) !== undefined) return false;
  return !/(?:['"`])(?:static|relative|absolute|fixed|sticky|initial|unset|inherit|revert(?:-layer)?)(?:['"`])/i.test(
    value.getText()
  );
}

function computedGlobal(node: ts.Node) {
  return (
    ts.isElementAccessExpression(node) &&
    ts.isIdentifier(node.expression) &&
    /^(?:window|document|globalThis|Reflect|CSS)$/.test(node.expression.text) &&
    !(
      ts.isCallExpression(node.argumentExpression) &&
      node.argumentExpression.expression.getText() === 'Symbol.for'
    ) &&
    !constantText(node.argumentExpression)
  );
}

function bareMediaQuery(node: ts.Node) {
  return (
    ts.isIdentifier(node) &&
    node.text === 'matchMedia' &&
    ts.isCallExpression(node.parent) &&
    node.parent.expression === node &&
    mediaQuery(node)
  );
}

function reflectiveAccess(key: string) {
  return (
    ASSIGN_STYLE.test(key) ||
    IMPERATIVE.test(key) ||
    /^(?:matchMedia|focus|scrollIntoView|setAttribute|innerWidth|innerHeight)$/.test(
      key
    )
  );
}

const APPEARANCE =
  /^(?:class(?:List|Name)?|style|css|sx|tw|as|ref|component|variant|appearance|tone|color|background|foreground|boardTheme|theme|bold|size|(?:min|max)?(?:width|height)|(?:min|max)(?:Width|Height)|lines|holds|wrap|align|justify|grow|shrink|self|gap|direction|padding\w*|margin\w*|columns|keyHint|shortcuts|shortcutRepeat|shortcutDescription|fullWidth|flex|overflow|placement|presentation|shape|radius|rounded|border|shadow|elevation|animation|transition|invisible|durationMs|breakpoint|fontSize|fontWeight|textAlign|objectFit|boxShadow|opacity|transform|cursor|whiteSpace|lineHeight|letterSpacing|position|inset|zIndex|layout|iconTone|tooltipPlacement|stackId|scroll|hideScrollbar|classNames|styles|innerHTML|outerHTML|dangerouslySetInnerHTML|estimateSize|class:.*|style:.*)$/;

export function appearanceAttribute(contract: boolean, key: string) {
  return (
    APPEARANCE.test(key) ||
    (contract &&
      /^(?:icon$|tabIndex$|role$|aria-|data-|use:|on:|attr:|prop:|bool:|class:|style:)/.test(
        key
      ))
  );
}

const observationFields = new Set<string>(OBSERVATION_FIELDS);
const observationSubjects = new Set<string>(OBSERVATION_SUBJECTS);

function metadataTarget(node: ts.Node) {
  const target = ts.findAncestor(
    node.parent,
    (parent) =>
      !ts.isParenthesizedExpression(parent) &&
      !ts.isJsxExpression(parent) &&
      !ts.isConditionalExpression(parent) &&
      !ts.isSatisfiesExpression(parent) &&
      !ts.isAsExpression(parent)
  );
  return (
    target !== undefined &&
    (ts.isPropertyAssignment(target) ||
      ts.isJsxAttribute(target) ||
      ts.isVariableDeclaration(target)) &&
    /[dD]ataSet$/.test(target.name.getText().replace(/['"]/g, ''))
  );
}

function observationAllowed(prop: ts.ObjectLiteralElementLike) {
  if (!ts.isPropertyAssignment(prop) && !ts.isShorthandPropertyAssignment(prop))
    return false;
  if (!ts.isIdentifier(prop.name) && !ts.isStringLiteral(prop.name))
    return false;
  const key = prop.name.text;
  if (key !== 'component') return observationFields.has(key);
  return (
    ts.isPropertyAssignment(prop) &&
    ts.isStringLiteral(prop.initializer) &&
    observationSubjects.has(prop.initializer.text)
  );
}

export function inspectObservation(
  node: ts.ObjectLiteralExpression,
  report: Report
) {
  if (!metadataTarget(node)) return;
  for (const prop of node.properties) {
    if (!observationAllowed(prop))
      report(
        prop,
        'contract-appearance',
        'Unsupported observation field ' + (prop.name?.getText() ?? 'spread')
      );
  }
}

const markup =
  /<(?:!doctype\s+html|\/?(?:html|body|style|h[1-6]|article|div|p|a|b|br|form|input|label|table|tr|td|fieldset|button|section|details|select|option|textarea|small|img|pre|main|aside|nav|ul|li|ol|canvas|svg|strong|span|dialog|video|audio|iframe|header|footer))(?=[\s/>])/i;
const pathOrSummaryOpen = /<(?:path|summary)\s/i;
function hasPathOrSummaryMarkup(text: string): boolean {
  const match = pathOrSummaryOpen.exec(text);
  return match !== null && text.includes('>', match.index + match[0].length);
}
function regexInput(node: ts.Node) {
  const parent = ts.isTemplateSpan(node.parent)
    ? node.parent.parent.parent
    : ts.isTemplateHead(node)
      ? node.parent.parent
      : node.parent;
  return (
    ts.isNewExpression(parent) &&
    ts.isIdentifier(parent.expression) &&
    parent.expression.text === 'RegExp'
  );
}
export function authoredMarkup(node: ts.Node) {
  if (!node.parent) return false;
  if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
    if (regexInput(node)) return false;
    return markup.test(node.text) || hasPathOrSummaryMarkup(node.text);
  }
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.PlusToken
  ) {
    const text = constantText(node);
    return !!text && markup.test(text);
  }
  return false;
}
