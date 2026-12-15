import ts from 'typescript';
import { DESIGN_SYSTEM_PACKAGES, type DesignSource } from './design-vocabulary';
import type { Finding } from './semantic-platform';
import { constantText, type Report } from './semantic-platform';
import { walkSyntaxTree } from './source-imports';

type Opening = ts.JsxOpeningElement | ts.JsxSelfClosingElement;
type Names = ReadonlyMap<string, string>;

const screens = new Set([
  'Page',
  'Directory',
  'Profile',
  'Edit',
  'GameMenuScreen',
  'Gather',
]);
const overlays = new Set([
  'Surface',
  'ResultSurface',
  'Change',
  'Confirmation',
]);
const containers = new Set([
  ...screens,
  ...overlays,
  'Section',
  'Task',
  'Collection',
  'Related',
  'Records',
  'Region',
]);
const controls = new Set([
  'Action',
  'Activate',
  'Command',
  'Destination',
  'Field',
  'PreferenceToggle',
  'Options',
]);
const text = new Set(['Heading', 'Narrative', 'Phrase', 'Notation']);

function prop(node: Opening, key: string) {
  return node.attributes.properties.find(
    (item): item is ts.JsxAttribute =>
      ts.isJsxAttribute(item) && item.name.getText() === key
  );
}
function value(node: Opening, key: string) {
  const init = prop(node, key)?.initializer;
  if (!init) return undefined;
  return constantText(ts.isJsxExpression(init) ? init.expression : init);
}

function ownsScroll(name: string, owner: Opening) {
  if (name === 'Page') return value(owner, 'purpose') !== 'workbench';
  return [
    'Records',
    'Region',
    'Profile',
    'Surface',
    'ResultSurface',
    'Edit',
  ].includes(name);
}

function incompatible(name: string, parent: string, owner: Opening) {
  if (screens.has(name) && (screens.has(parent) || overlays.has(parent)))
    return 'use a section or navigate to a separate screen';
  if ((name === 'Records' || name === 'Region') && ownsScroll(parent, owner))
    return 'keep one scroll owner and use Section for inline content';
  if (name === 'Task' && parent === 'Task') return 'use Section inside a card';
  if (controls.has(name) && controls.has(parent))
    return 'use sibling controls with separate targets';
  if (
    text.has(parent) &&
    (containers.has(name) || ['Action', 'Heading', 'Narrative'].includes(name))
  )
    return 'use Phrase for inline text or a separate block';
  return undefined;
}
function inspectParent(
  node: Opening,
  name: string,
  names: Names,
  report: Report
) {
  let ancestor: ts.Node | undefined = node.parent;
  if (ts.isJsxOpeningElement(node)) ancestor = ancestor.parent;
  while (ancestor) {
    if (ts.isJsxElement(ancestor)) {
      const owner = ancestor.openingElement;
      const parent = names.get(owner.tagName.getText()) ?? '';
      const conflict = incompatible(name, parent, owner);
      if (conflict)
        return report(
          node,
          'composition',
          name + ' inside ' + parent + ' — ' + conflict
        );
      if (overlays.has(parent)) return;
    }
    ancestor = ancestor.parent;
  }
}

function primaryAction(child: ts.JsxChild, names: Names) {
  const opening = ts.isJsxElement(child) ? child.openingElement : child;
  if (!ts.isJsxOpeningElement(opening) && !ts.isJsxSelfClosingElement(opening))
    return undefined;
  if (
    names.get(opening.tagName.getText()) !== 'Action' ||
    prop(opening, 'selected')
  )
    return undefined;
  if (prop(opening, 'purpose') && value(opening, 'purpose') !== 'primary')
    return undefined;
  return opening;
}
function inspectChildren(
  element: ts.JsxElement | ts.JsxFragment,
  names: Names,
  report: Report,
  group: { primary: boolean }
) {
  for (const child of element.children) {
    if (ts.isJsxFragment(child)) {
      inspectChildren(child, names, report, group);
      continue;
    }
    if (
      (ts.isJsxText(child) && child.text.trim()) ||
      (ts.isJsxExpression(child) && constantText(child.expression)?.trim())
    ) {
      report(
        child,
        'composition',
        'Unstyled text — choose Heading, Narrative or Phrase'
      );
      continue;
    }
    const opening = primaryAction(child, names);
    if (!opening) continue;
    if (group.primary)
      report(
        opening,
        'composition',
        'Multiple primary actions — choose one primary and mark secondary actions as alternative or support'
      );
    group.primary = true;
  }
}

export function inspectComposition(
  node: Opening,
  names: Names,
  report: Report
) {
  const name = names.get(node.tagName.getText());
  if (!name) return;
  if (!overlays.has(name)) inspectParent(node, name, names, report);
  if (containers.has(name) && ts.isJsxElement(node.parent))
    inspectChildren(node.parent, names, report, { primary: false });
  if (
    controls.has(name) ||
    overlays.has(name) ||
    screens.has(name) ||
    name === 'Entry'
  ) {
    for (const key of ['label', 'title', 'route', 'name']) {
      if (value(node, key)?.trim() === '')
        report(node, 'composition', name + ' needs a non-empty ' + key);
    }
  }
}
export function domainRenderer(path: string): boolean {
  const pkg = path.split('/').slice(0, 2).join('/');
  return (
    DESIGN_SYSTEM_PACKAGES.has(pkg) &&
    pkg !== 'pkgs/ui-root-client-ts' &&
    pkg !== 'pkgs/ui-semantic-client-ts' &&
    path.startsWith(pkg + '/src/') &&
    /\.[cm]?[jt]sx?$/.test(path) &&
    !/\.(?:stories|example|test)\./.test(path)
  );
}
const FRAME =
  /(?:^|\/)ui-root-client-ts\/(?:src\/)?(?:screen-base|content-screen|collection-screen|menu-screen|form-screen|profile-screen-layout|responsive-surface|modal-root|modal-backdrop|modal-content|confirmation-modal|mutation-modal)(?:\/|$)/;
export function frameFindings(
  file: DesignSource,
  reference: (node: ts.Node) => string | undefined
): Finding[] {
  if (!/ui-root-client-ts|<(?:dialog|main)\b/.test(file.text)) return [];
  const source = ts.createSourceFile(
    file.path,
    file.text,
    ts.ScriptTarget.Latest,
    true
  );
  const findings: Finding[] = [];
  walkSyntaxTree(source, (node) => {
    const ref = reference(node);
    const raw =
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      /^(?:dialog|main)$/.test(node.tagName.getText());
    if (!raw && (!ref || !FRAME.test(ref))) return;
    const pos = source.getLineAndCharacterOfPosition(node.getStart(source));
    findings.push({
      path: file.path,
      line: pos.line + 1,
      column: pos.character + 1,
      kind: 'composition',
      detail:
        'Use a semantic page or surface template instead of constructing a frame in domain UI',
    });
  });
  return findings;
}
