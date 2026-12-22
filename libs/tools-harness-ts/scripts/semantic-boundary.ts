import ts from 'typescript';
import { DESIGN_SYSTEM_PACKAGES, type DesignSource } from './design-vocabulary';
import {
  exampleSource,
  inspectExampleAccess,
  isContractReference,
  toolContract,
} from './semantic-operations';
import {
  appearanceAttribute,
  authoredMarkup,
  constantText,
  inspectObservation,
  platformAccess,
  propertyKey,
  type Report,
  reflectiveWrite,
  spatialValue,
  testDriver,
  webRenderer,
} from './semantic-platform';
import { walkSyntaxTree } from './source-imports';
import { stateContractViolations } from './state-contract';

const SEMANTIC =
  /^@pkgs\/(?:game-sensory-client-ts\/(?:feedback|live-position)|space-ui-client-ts\/visit|ui-root-shared-ts\/document-build|ui-tools-server-ts\/(?:setup|documents)|ui-evidence-shared-ts\/(?:identity-sample|documents)|device-capacitor-client-ts\/wall-capacitor|sokoban-board-client-ts\/warehouse|battleship-board-client-ts\/(?:waters|encounter|deployment)|hearts-board-client-ts\/deal|quoridor-board-client-ts\/position|chess-board-root-client-ts\/(?:position|match)|ui-catalog-client-ts\/catalog|ui-devtools-client-ts\/(?:inspector|notebook|observation)|ui-records-client-ts\/(?:authoring|history|library|listing|register|summary)|design-system-client-ts\/(?:application-host|preferences|feedback-evidence|design-system-commands)|collab-ui-client-ts\/(?:game-picture|play-shelf|presence|session-control|space-cards|space-directory)|game-board-ui-client-ts\/(?:diagrams|composition|four-in-line|letters|paths|race|rally|rally\/instructions)|game-ui-client-ts\/(?:participants|game-command|game-menu-screen|game-activity|game-subject|return-to-game|game-result\/completion)|game-companion-client-ts\/(?:analysis|puzzle-tasks|guidance|review)|ui-recovery-client-ts\/(?:recovery|opening)|ui-shell-client-ts\/(?:opening|evidence|evidence-draft|external-session|browser-entry|notification-session|subject|tasks|workspace-entry)|ui-semantic-client-ts\/semantic-(?:action|navigation|page|content|collection|profile|section|session|identity|field|selection|state|status|surface))$/;
const ENTRY = /^@pkgs\/ui-shell-client-ts\/report-entry$/;
const RENDER_PACKAGES = new Set([
  ...Array.from(DESIGN_SYSTEM_PACKAGES, (path) =>
    path.slice(path.indexOf('/') + 1)
  ),
  'device-capacitor-client-ts',
]);
const UI_LIBRARY =
  /^(?:@ui-sdk|@kobalte|@ark-ui|@radix-ui|@mui|@chakra-ui|@emotion|@headlessui|@hope-ui|@suid|emulates\/(?:ui|notifications\/ui)|@pandacss|@vanilla-extract|@stitches|@floating-ui|framer-motion|motion|solid-styled-components|styled-components|solid-styled|@tailwindcss|tailwindcss|lucide-solid|solid-icons)(?:\/|$)/;
const RENDER_API =
  /^(?:createElement(?:NS)?|innerHTML|outerHTML|insertAdjacentHTML|adoptedStyleSheets|classList|className|style|cssText|setProperty|insertRule|animate|getBoundingClientRect|getComputedStyle|matchMedia|innerWidth|innerHeight|visualViewport|requestAnimationFrame|scrollIntoView|focus|showModal|startViewTransition)$/;
const STYLE_FILE = /\.(?:css|less|scss|sass|styl|pcss)(?:[?#]|$)/;
export const UI_ASSET = /\.(?:css|less|scss|sass|styl|pcss|html)$/;
const SOURCE = /\.[cm]?[jt]sx?$/;
const RENDER_CALL =
  /^(?:animate|startViewTransition|insertRule|insertAdjacentHTML|showModal|createElementNS|setProperty)$/;
const RENDER_TAG = /^(?:css|styled|keyframes|createGlobalStyle)(?:\.|$)/;
const FACTORY = /^(?:h|jsx|jsxs|jsxDEV|createElement|createComponent|dynamic)$/;
const CONTRACT_ATTRIBUTE =
  /^(?:class(?:List|Name)?|style|sx|css|tw|innerHTML|outerHTML|dangerouslySetInnerHTML|class:.*|style:.*)$/;

export type Finding = {
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly kind: string;
  readonly detail: string;
};

export function sourcePackage(path: string): string {
  return /^(?:apps|libs|pkgs)\/[^/]+\//.test(path)
    ? path.split('/').slice(0, 2).join('/')
    : '';
}

export function applicationSource(path: string): boolean {
  if (!(SOURCE.test(path) || UI_ASSET.test(path))) return false;
  const pkg = sourcePackage(path);
  if (!pkg) return true;
  return (
    !DESIGN_SYSTEM_PACKAGES.has(pkg) &&
    !path.startsWith(pkg + '/tests/') &&
    !/\.test\.[cm]?[jt]sx?$/.test(path) &&
    !(path.startsWith(pkg + '/scripts/') && testDriver(path))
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

function loaderInvocation(node: ts.Expression): boolean {
  if (node.kind === ts.SyntaxKind.ImportKeyword) return true;
  if (ts.isIdentifier(node)) return node.text === 'require';
  if (ts.isPropertyAccessExpression(node))
    return /^(?:require\.(?:resolve|call)|module\.require|import\.meta\.(?:glob|resolve))$/.test(
      node.getText()
    );
  return false;
}

function moduleCall(node: ts.Node): ts.Node | undefined {
  if (ts.isCallExpression(node) && loaderInvocation(node.expression))
    return (
      node.arguments[node.expression.getText() === 'require.call' ? 1 : 0] ??
      node
    );
  return undefined;
}

function moduleName(literal: string): string {
  return literal
    .replace(/%([a-f0-9]{2})/gi, (_, digits: string) =>
      String.fromCharCode(Number.parseInt(digits, 16))
    )
    .replaceAll('\\', '/')
    .replace(/[?#].*$/, '')
    .replace(/\/+(?:\.\/)+/g, '/')
    .replace(/\/{2,}/g, '/');
}

function importedContracts(statement: ts.Statement) {
  if (
    !ts.isImportDeclaration(statement) ||
    !ts.isStringLiteral(statement.moduleSpecifier) ||
    !SEMANTIC.test(statement.moduleSpecifier.text) ||
    statement.importClause?.isTypeOnly
  )
    return undefined;
  const named = statement.importClause?.namedBindings;
  return named && ts.isNamedImports(named) ? named : undefined;
}

function semanticBindings(source: ts.SourceFile): Map<string, string> {
  const bindings = new Map<string, string>();
  for (const statement of source.statements) {
    const named = importedContracts(statement);
    if (!named) continue;
    for (const specifier of named.elements) {
      if (!specifier.isTypeOnly)
        bindings.set(
          specifier.name.text,
          specifier.propertyName?.text ?? specifier.name.text
        );
    }
  }
  return bindings;
}

function privateRenderer(name: string): boolean {
  if (SEMANTIC.test(name) || ENTRY.test(name)) return false;
  return name
    .split('/')
    .some(
      (part) =>
        RENDER_PACKAGES.has(part) || /-board(?:-root)?-client-ts$/.test(part)
    );
}

function localAsset(init: ts.Expression | undefined) {
  if (
    !init ||
    !ts.isPropertyAccessExpression(init) ||
    init.name.text !== 'href' ||
    !ts.isNewExpression(init.expression)
  )
    return undefined;
  const url = init.expression;
  const file = url.arguments?.[0];
  return url.expression.getText() === 'URL' &&
    file &&
    ts.isStringLiteralLike(file) &&
    /^\/(?!\/)/.test(file.text)
    ? file
    : undefined;
}

function staticModulePath(ref: ts.Node): ts.Node {
  if (!ts.isIdentifier(ref)) return ref;
  const block = ts.findAncestor(ref, ts.isBlock);
  if (!block) return ref;
  for (const stmt of block.statements) {
    if (
      !ts.isVariableStatement(stmt) ||
      !(stmt.declarationList.flags & ts.NodeFlags.Const)
    )
      continue;
    for (const decl of stmt.declarationList.declarations) {
      if (ts.isIdentifier(decl.name) && decl.name.text === ref.text)
        return localAsset(decl.initializer) ?? ref;
    }
  }
  return ref;
}

function inspectReference(node: ts.Node, report: Report): void {
  const module = moduleReference(node);
  if (!module) return;
  const ref = staticModulePath(module);
  if (!ts.isStringLiteralLike(ref))
    return report(ref, 'computed-module', ref.getText());
  const name = moduleName(ref.text);
  const access = inspectExampleAccess(node, name, ref.text);
  if (access === 'invalid') return report(ref, 'indirect-contract', name);
  if (access === 'fixture') return;
  if (/^@pkgs\/[^/]+-(?:client|shared|server)-ts\/testing(?:\/|$)/.test(name))
    return report(ref, 'test-infrastructure', name);
  if (toolScript(node.getSourceFile().fileName) && toolContract(node, ref.text))
    return;
  inspectModule(node, ref, name, report);
}

function inspectModule(
  node: ts.Node,
  ref: ts.StringLiteralLike,
  name: string,
  report: Report
) {
  if (
    name === '@pkgs/ui-root-shared-ts/document-build' &&
    !node.getSourceFile().fileName.includes('-server-ts/')
  )
    return report(ref, 'private-module', name);
  if (
    name === '@pkgs/tailwind-shared-ts/compiler' &&
    node.getSourceFile().fileName.includes('-server-ts/') &&
    ts.isExportDeclaration(node)
  )
    return;
  if (privateRenderer(name)) return report(ref, 'private-module', name);
  if (UI_LIBRARY.test(name) || webRenderer(node, name))
    return report(ref, 'ui-library', name);
  if (STYLE_FILE.test(name)) return report(ref, 'stylesheet-import', name);
  inspectContractImport(node, ref, name, report);
}

function inspectContractImport(
  node: ts.Node,
  ref: ts.StringLiteralLike,
  name: string,
  report: Report
) {
  if (ENTRY.test(name)) {
    if (!ts.isImportDeclaration(node) || name !== ref.text)
      report(ref, 'indirect-contract', name);
    return;
  }
  if (SEMANTIC.test(name)) {
    const bindings =
      ts.isImportDeclaration(node) && node.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings) || ref.text !== name)
      report(ref, 'indirect-contract', name);
    return;
  }
}

function appearanceIssue(contract: boolean, key: string): string {
  if (contract) return 'contract-appearance';
  return CONTRACT_ATTRIBUTE.test(key) ? 'styling' : 'presentation';
}

function inspectElement(
  node: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
  names: Map<string, string>,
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
      if (!contract && key === 'position' && spatialValue(prop)) {
        report(prop, 'domain-position', name + '.' + key);
        continue;
      }
      if (appearanceAttribute(contract, key))
        report(prop, appearanceIssue(contract, key), name + '.' + key);
    }
  }
}

function inspectProperty(node: ts.Node, report: Report): void {
  if (authoredMarkup(node)) report(node, 'authored-markup', 'HTML content');
  const key = propertyKey(node);
  platformAccess(node, key, report);
  if (key && RENDER_API.test(key)) {
    report(node, 'render-api', key);
  }
  if (
    (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) &&
    /(?:var\(\s*--ui-|@(?:media|keyframes|supports|container)\b|<style\b)/.test(
      node.text
    )
  )
    report(node, 'style-literal', node.text.slice(0, 60));
}

function renderArgument(arg: ts.Expression | undefined): boolean {
  if (!arg) return false;
  if (ts.isArrowFunction(arg) && !ts.isBlock(arg.body))
    return literalTag(arg.body);
  return literalTag(arg);
}

function literalTag(value: ts.Expression) {
  return ts.isStringLiteralLike(value) && /^[a-z]/.test(value.text);
}

function inspectMethod(
  node: ts.CallExpression,
  method: string,
  report: Report
) {
  reflectiveWrite(node, method, report);
  const attr = node.arguments[method.endsWith('NS') ? 1 : 0];
  if (
    /^(?:set|toggle|remove)Attribute(?:NS)?$/.test(method) &&
    /^(?:style|class|hidden|tabindex|autofocus|popover)$/i.test(
      constantText(attr) ?? ''
    )
  )
    return report(node, 'render-write', method);
  if (RENDER_CALL.test(method)) return report(node, 'render-write', method);
}

function inspectResource(
  node: ts.CallExpression,
  name: string | undefined,
  report: Report
) {
  if (
    name &&
    /^(?:readFileSync|readFile|createReadStream|file|fetch)$/.test(name)
  ) {
    const resource = node.arguments[0]?.getText() ?? '';
    if (/\.(?:css|less|scss|sass|styl|pcss)\b/.test(resource))
      report(node, 'stylesheet-import', resource.slice(0, 80));
  }
}

function inspectCall(node: ts.CallExpression, report: Report) {
  const call = node.expression;
  const name = ts.isIdentifier(call) ? call.text : propertyKey(call);
  inspectResource(node, name, report);
  if (!ts.isIdentifier(call)) {
    if (name) inspectMethod(node, name, report);
    return;
  }
  if (FACTORY.test(call.text) && renderArgument(node.arguments[0]))
    report(node, 'render-factory', call.text);
  if (
    /^(?:eval|Function|createElement|css|keyframes|styled|jsx|jsxs|jsxDEV)$/.test(
      call.text
    )
  )
    report(node, 'indirect-renderer', call.text);
  if (
    /^(?:matchMedia|getComputedStyle|requestAnimationFrame|createElement)$/.test(
      call.text
    )
  )
    report(node, 'render-api', call.text);
}

function indirectLoader(node: ts.Node): boolean {
  if (!ts.isIdentifier(node) || node.text !== 'require') return false;
  const parent = node.parent;
  if (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent))
    return parent.initializer === node;
  if (ts.isCallExpression(parent)) return parent.expression !== node;
  return (
    ts.isShorthandPropertyAssignment(parent) ||
    ts.isElementAccessExpression(parent)
  );
}

function inspectBypass(node: ts.Node, report: Report) {
  if (
    ts.isTaggedTemplateExpression(node) &&
    RENDER_TAG.test(node.tag.getText())
  )
    report(node, 'indirect-renderer', node.tag.getText());
  if (
    ts.isNewExpression(node) &&
    ts.isIdentifier(node.expression) &&
    /^(?:Function|CSSStyleSheet|KeyframeEffect|Animation|ResizeObserver|IntersectionObserver)$/.test(
      node.expression.text
    )
  )
    report(node, 'indirect-renderer', node.expression.text);
  if (indirectLoader(node)) report(node, 'computed-module', node.getText());
}

function inspectExpression(node: ts.Node, report: Report): void {
  inspectProperty(node, report);
  if (ts.isObjectLiteralExpression(node)) inspectObservation(node, report);
  if (
    (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) &&
    node.type.getText() !== 'const'
  )
    report(
      node,
      node.getSourceFile().fileName.endsWith('x')
        ? 'contract-assertion'
        : 'assertion',
      node.type.getText()
    );
  if (ts.isCallExpression(node)) inspectCall(node, report);
  inspectBypass(node, report);
}

export function fixtureSource(path: string) {
  return (
    /^(?:apps|libs|pkgs)\/[^/]+\/(?:tests\/|.*\.test\.)/.test(path) &&
    (SOURCE.test(path) || UI_ASSET.test(path)) &&
    !testDriver(path) &&
    !DESIGN_SYSTEM_PACKAGES.has(path.split('/').slice(0, 2).join('/'))
  );
}

export function forbiddenFixtureAccess(finding: Finding) {
  return /^(?:intrinsic|styling|presentation|forwarding|contract-spread|contract-appearance|contract-assertion|contract-suppression|ui-library|private-module|stylesheet-import|stylesheet|markup)$/.test(
    finding.kind
  );
}

export function toolScript(path: string) {
  return (
    testDriver(path) &&
    path.includes('/scripts/') &&
    SOURCE.test(path) &&
    !/(?:\.test\.|\/tests\/)/.test(path)
  );
}
export function semanticFindings(file: DesignSource): Finding[] {
  if (file.path.startsWith('apps/review-harness-ts/'))
    return inspectSemanticSource(file).filter(
      (f) => f.kind === 'private-module'
    );
  if (toolScript(file.path))
    return inspectSemanticSource(file).filter(
      (f) =>
        f.kind === 'private-module' ||
        f.kind === 'authored-markup' ||
        f.kind === 'intrinsic' ||
        f.kind === 'stylesheet-import' ||
        f.kind === 'ui-library' ||
        f.kind === 'styling' ||
        f.kind === 'presentation'
    );

  if (applicationSource(file.path)) return inspectSemanticSource(file);
  if (!fixtureSource(file.path)) return [];
  return inspectSemanticSource(file).filter(forbiddenFixtureAccess);
}

export function inspectSemanticSource(file: DesignSource): Finding[] {
  const { path, text } = file;
  if (
    path.endsWith('.html') &&
    /^(?:<!doctype html>\s*)?<script type="module" src="(?:\.?\/src\/|\.\/)[a-z0-9-]+\.[jt]sx?"><\/script>$/.test(
      text.trim()
    )
  )
    return [];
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
  if (/@ts-(?:nocheck|ignore|expect-error)\b/.test(text))
    report(source, 'contract-suppression', 'TypeScript suppression');
  if (/@jsx(?:ImportSource|Runtime|Factory)?\s/.test(text))
    report(source, 'indirect-renderer', 'JSX override');
  walkSyntaxTree(source, (node) => {
    inspectReference(node, report);
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))
      inspectElement(node, bindings, report);
    if (ts.isIdentifier(node) && !isContractReference(node, bindings))
      report(node, 'indirect-contract', node.text);
    inspectExpression(node, report);
  });
  return results;
}

const CONTRACT_ISSUE =
  /^(?:intrinsic|styling|ui-library|stylesheet-import|private-module|indirect-renderer|forwarding|contract-spread|contract-appearance|contract-assertion|contract-suppression|indirect-contract)$/;
const RENDER_ISSUE =
  /^(?:render-write|render-factory|authored-markup|markup|stylesheet|style-literal)$/;

function restrictedModule(finding: Finding) {
  if (finding.kind === 'test-infrastructure')
    return exampleSource(finding.path) || !testDriver(finding.path);
  return finding.kind === 'computed-module' && !testDriver(finding.path);
}

export function isViolation(finding: Finding) {
  return (
    CONTRACT_ISSUE.test(finding.kind) ||
    restrictedModule(finding) ||
    RENDER_ISSUE.test(finding.kind) ||
    finding.kind === 'presentation' ||
    (finding.kind === 'assertion' && finding.detail !== 'unknown')
  );
}

export function contractViolations(
  pkg: string,
  files: readonly DesignSource[]
): string[] {
  const errors: string[] = [];
  for (const file of files) {
    const path = pkg ? pkg + '/' + file.path : file.path;
    for (const f of semanticFindings({ path, text: file.text })) {
      if (isViolation(f))
        errors.push(
          f.path + ':' + String(f.line) + ': ' + f.kind + ' ' + f.detail
        );
    }
  }
  return [...errors, ...stateContractViolations(pkg, files)];
}
