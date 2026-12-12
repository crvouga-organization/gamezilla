import ts from 'typescript';
import {
  DESIGN_SYSTEM_PACKAGES,
  type DesignSource,
  designProfile,
} from './design-vocabulary';
import { isProductionSource } from './production-source';
import { walkSyntaxTree } from './source-imports';

const INTERNAL =
  /(?:^|\/)ui-root-client-ts\/(?:src\/)?(?:private-[^/]+|internal|button|text|text-classes|heading|text-input|textarea|form-field|select|segmented-control|chip-group|checkbox|switch|button-parts|button-face|use-mutation-button|notice|badge|loading-state|empty-state|error-state|spinner|responsive-surface|confirmation-modal|mutation-modal|mutation-modal-parts|toast-stack)(?:[./]|$)/;
const SEMANTIC =
  /^@pkgs\/ui-root-client-ts\/semantic-(?:application|preview|action|content|identity|field|selection|state|confirmation|status|surface|alert|value)$/;
const SYSTEM =
  /^@pkgs\/(?:ui-root-(?:shared|client)|design-system-client|game-(?:board-)?ui-client|space-ui-client|ui-devtools-client|[a-z-]+-board(?:-root)?-client)-ts\//;
const UI_LIBRARY =
  /^(?:@ui-sdk|@kobalte|@ark-ui|@radix-ui|@mui|@chakra-ui|@emotion|@headlessui|@hope-ui|@suid|@crvouga\/mockingbird-ui|styled-components|solid-styled|tailwindcss|lucide-solid|solid-icons)(?:\/|$)/;
const APPEARANCE =
  /^(?:class(?:List|Name)?|style|css|sx|tw|as|ref|component|variant|appearance|tone|color|background|foreground|theme|bold|size|(?:min|max)?(?:width|height)|(?:min|max)(?:Width|Height)|lines|holds|wrap|align|justify|grow|shrink|self|gap|direction|padding\w*|margin\w*|columns|fullWidth|flex|overflow|placement|presentation|shape|radius|rounded|border|shadow|elevation|animation|transition|position|inset|zIndex|layout|iconTone|tooltipPlacement|tooltipFloating|stackId|scroll|hideScrollbar|estimateSize|class:.*|style:.*)$/;
const RENDER_API =
  /^(?:createElement(?:NS)?|innerHTML|outerHTML|insertAdjacentHTML|adoptedStyleSheets|classList|className|style|cssText|setProperty|insertRule|animate|getBoundingClientRect|getComputedStyle|matchMedia|innerWidth|innerHeight|visualViewport|requestAnimationFrame|scrollIntoView|focus|showModal|startViewTransition)$/;
const STYLE_FILE = /\.(?:css|less|scss|sass|styl|pcss)(?:[?#]|$)/;
const SOURCE = /\.[cm]?[jt]sx?$/;
const CONTRACT_ATTRIBUTE =
  /^(?:class(?:List|Name)?|style|sx|css|tw|class:.*|style:.*)$/;

export type Finding = {
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly kind: string;
  readonly detail: string;
};

export function applicationSource(path: string): boolean {
  const pkg = path.split('/').slice(0, 2).join('/');
  return (
    /^(?:apps|libs|pkgs)\/[^/]+\/src\//.test(path) &&
    (SOURCE.test(path) || STYLE_FILE.test(path) || path.endsWith('.html')) &&
    !/\.d\.[cm]?ts$/.test(path) &&
    isProductionSource(path) &&
    !DESIGN_SYSTEM_PACKAGES.has(pkg) &&
    pkg !== 'pkgs/ui-root-shared-ts'
  );
}

function moduleReference(node: ts.Node): ts.Node | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
    return node.moduleSpecifier;
  if (ts.isExternalModuleReference(node)) return node.expression;
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
    return node.argument.literal;
  return moduleCall(node);
}

function moduleCall(node: ts.Node): ts.Node | undefined {
  if (
    ts.isCallExpression(node) &&
    (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
  )
    return node.arguments[0] ?? node;
  return undefined;
}

function moduleName(literal: string): string {
  return literal
    .replaceAll('\\', '/')
    .replace(/[?#].*$/, '')
    .replace(/\/+(?:\.\/)+/g, '/')
    .replace(/\/{2,}/g, '/');
}

function semanticBindings(source: ts.SourceFile): Set<string> {
  const bindings = new Set<string>();
  for (const statement of source.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      !SEMANTIC.test(statement.moduleSpecifier.text)
    )
      continue;
    const named = statement.importClause?.namedBindings;
    if (
      !named ||
      !ts.isNamedImports(named) ||
      statement.importClause?.isTypeOnly
    )
      continue;
    for (const specifier of named.elements) {
      if (!specifier.isTypeOnly) bindings.add(specifier.name.text);
    }
  }
  return bindings;
}

type Report = (node: ts.Node, kind: string, detail: string) => void;

function inspectReference(node: ts.Node, report: Report): void {
  const ref = moduleReference(node);
  if (!ref) return;
  if (!ts.isStringLiteralLike(ref))
    return report(ref, 'computed-module', ref.getText());
  const name = moduleName(ref.text);
  if (INTERNAL.test(name) || /ui-root-client-ts\/(?:src|.*\/\.\.)\//.test(name))
    return report(ref, 'private-module', name);
  if (UI_LIBRARY.test(name)) return report(ref, 'ui-library', name);
  if (STYLE_FILE.test(name)) return report(ref, 'stylesheet-import', name);
  inspectContractImport(node, ref, name, report);
}

function inspectContractImport(
  node: ts.Node,
  ref: ts.StringLiteralLike,
  name: string,
  report: Report
) {
  if (SEMANTIC.test(name)) {
    const bindings =
      ts.isImportDeclaration(node) && node.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings) || ref.text !== name)
      report(ref, 'indirect-contract', name);
    return;
  }
  if (SYSTEM.test(name)) report(ref, 'design-dependency', name);
}

function isTagReference(node: ts.Identifier): boolean {
  const parent = node.parent;
  return (
    ts.isImportSpecifier(parent) ||
    ts.isTypeQueryNode(parent) ||
    ((ts.isJsxClosingElement(parent) ||
      ts.isJsxOpeningElement(parent) ||
      ts.isJsxSelfClosingElement(parent)) &&
      parent.tagName === node) ||
    (ts.isCallExpression(parent) &&
      parent.expression === node &&
      /^use[A-Z]/.test(node.text))
  );
}

function appearanceIssue(contract: boolean, key: string): string {
  if (contract) return 'contract-appearance';
  return CONTRACT_ATTRIBUTE.test(key) ? 'styling' : 'presentation';
}

function inspectContractValue(attr: ts.JsxAttribute, report: Report): void {
  if (!attr.initializer || !ts.isJsxExpression(attr.initializer)) return;
  const expression = attr.initializer.expression;
  if (!expression) return;
  walkSyntaxTree(
    expression,
    (value) => {
      if (ts.isAsExpression(value) && value.type.getText() !== 'const')
        report(value, 'contract-assertion', attr.name.getText());
    },
    (value) => (ts.isParenthesizedExpression(value) ? [value.expression] : [])
  );
}

function inspectElement(
  node: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
  names: Set<string>,
  report: Report
): void {
  const name = node.tagName.getText();
  const contract = names.has(name);
  if (/^[a-z]/.test(name) && !name.includes('.'))
    report(node.tagName, 'intrinsic', name);
  for (const prop of node.attributes.properties) {
    if (ts.isJsxSpreadAttribute(prop)) {
      report(prop, contract ? 'contract-spread' : 'forwarding', name);
    } else {
      const key = prop.name.getText();
      if (contract) inspectContractValue(prop, report);
      if (APPEARANCE.test(key))
        report(prop, appearanceIssue(contract, key), name + '.' + key);
    }
  }
}

function inspectProperty(node: ts.Node, report: Report): void {
  const key = ts.isPropertyAccessExpression(node)
    ? node.name.text
    : ts.isElementAccessExpression(node) &&
        ts.isStringLiteralLike(node.argumentExpression)
      ? node.argumentExpression.text
      : undefined;
  if (key && RENDER_API.test(key)) report(node, 'render-api', key);
  if (
    ts.isStringLiteralLike(node) &&
    /(?:var\(\s*--ui-|@(?:media|keyframes)\b|<style\b)/.test(node.text)
  )
    report(node, 'style-literal', node.text.slice(0, 60));
}

function inspectExpression(node: ts.Node, report: Report): void {
  inspectProperty(node, report);
  if (
    (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) &&
    node.type.getText() !== 'const'
  )
    report(node, 'assertion', node.type.getText());
  if (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    /^(?:eval|matchMedia|getComputedStyle|requestAnimationFrame|createElement|jsx|jsxs)$/.test(
      node.expression.text
    )
  )
    report(node, 'render-api', node.expression.text);
}

export function semanticFindings(file: DesignSource): Finding[] {
  const { path, text } = file;
  if (!applicationSource(path)) return [];
  if (!SOURCE.test(path))
    return [
      {
        path,
        line: 1,
        column: 1,
        kind: STYLE_FILE.test(path) ? 'stylesheet' : 'markup',
        detail: path,
      },
    ];
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const bindings = semanticBindings(source);
  const results: Finding[] = [];
  const report: Report = (node, kind, detail) => {
    const pos = source.getLineAndCharacterOfPosition(node.getStart(source));
    results.push({
      path,
      line: pos.line + 1,
      column: pos.character + 1,
      kind,
      detail,
    });
  };
  walkSyntaxTree(source, (node) => {
    inspectReference(node, report);
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))
      inspectElement(node, bindings, report);
    if (
      ts.isIdentifier(node) &&
      bindings.has(node.text) &&
      !isTagReference(node)
    )
      report(node, 'indirect-contract', node.text);
    inspectExpression(node, report);
  });
  return results;
}

const CONTRACT_ISSUE =
  /^(?:private-module|contract-spread|contract-appearance|contract-assertion|indirect-contract)$/;
const PRODUCT_ISSUE =
  /^(?:intrinsic|styling|ui-library|stylesheet|stylesheet-import|style-literal)$/;

function isViolation(finding: Finding, product: boolean) {
  return (
    CONTRACT_ISSUE.test(finding.kind) ||
    (product && PRODUCT_ISSUE.test(finding.kind)) ||
    (finding.kind === 'computed-module' && finding.path.endsWith('x'))
  );
}

export function contractViolations(
  pkg: string,
  files: readonly DesignSource[]
): string[] {
  const errors: string[] = [];
  const product = designProfile(pkg) === 'product' || pkg.startsWith('apps/');
  for (const file of files) {
    const path = pkg + '/' + file.path;
    if (!applicationSource(path)) continue;
    if (
      !product &&
      !path.endsWith('x') &&
      !/(?:ui-root-client-ts|\\)/.test(file.text)
    )
      continue;
    for (const f of semanticFindings({ path, text: file.text })) {
      if (isViolation(f, product))
        errors.push(
          f.path + ':' + String(f.line) + ': ' + f.kind + ' ' + f.detail
        );
    }
  }
  return errors;
}
