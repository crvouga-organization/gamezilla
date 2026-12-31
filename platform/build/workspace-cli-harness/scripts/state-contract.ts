import ts from 'typescript';
import { walkSyntax } from './bounded-walk';
import { workspaceSource } from './workspace-model';

type SourceText = { readonly path: string; readonly text: string };

type StateRule =
  | 'change'
  | 'thrown-copy'
  | 'failed-read'
  | 'empty-wait'
  | 'private-copy';

const ADVICE: Readonly<Record<StateRule, string>> = {
  change:
    'give <Change> an errorBody: say what is still true and what to do next',
  'thrown-copy':
    'throw explained(reason) for a reason the person can read; never show another error message',
  'failed-read':
    'use <Failure read="absent"> or <Failure read="outdated">, which own the advice',
  'empty-wait':
    'pass read to <Empty> instead of drawing the wait beside the empty state',
  'private-copy':
    'use <Empty subject="private">, which owns the words for private content',
};

const STATE_CONTRACT_EXCEPTIONS: Readonly<
  Record<string, Readonly<Partial<Record<StateRule, string>>>>
> = {
  'product/app-shell/app-root-client/src/boot-error-screen.tsx': {
    'thrown-copy':
      'technical details of an app that did not start, for a report to us',
  },
  'product/app-shell/app-root-client/src/crash-screen.tsx': {
    'thrown-copy': 'technical details of a crash, for a report to us',
  },
  'product/friends/friends-client/src/friend-user-screen-content.tsx': {
    'empty-wait': 'one item, not a list: there is no row shape to wait with',
  },
  'product/play/game-matchmaking-client/src/multiplayer-link-screen-view.tsx': {
    'failed-read':
      'an old link, not a read: it says the link may be out of date',
  },
  'product/play/game-matchmaking-client/src/multiplayer-status-view.tsx': {
    'empty-wait': 'one item, not a list: there is no row shape to wait with',
  },
  'product/play/game-puzzle-client/src/catalogue-load.ts': {
    'thrown-copy':
      'a developer source view prints the reason a catalogue file failed',
  },
  'product/play/game-puzzle-client/src/puzzle-link-screen-view.tsx': {
    'empty-wait': 'one item, not a list: there is no row shape to wait with',
  },
  'product/play/game-puzzle-client/src/puzzle-review-screen-view.tsx': {
    'empty-wait': 'one item, not a list: there is no row shape to wait with',
  },
};

function inScope(path: string) {
  const pkg = workspaceSource(path);
  return (
    pkg?.tier === 'product' && pkg.layer === 'client' && /\.tsx?$/.test(path)
  );
}

const NOT_APP = /(\.stories\.|\.example\.|\.test\.)/;
const READ_ADVICE = /check your connection and try again|out of date/i;
const TRANSLATED = new Set(['t', 'msg']);

function attribute(
  element: ts.JsxOpeningLikeElement,
  name: string
): ts.JsxAttribute | undefined {
  return element.attributes.properties.find(
    (property): property is ts.JsxAttribute =>
      ts.isJsxAttribute(property) && property.name.getText() === name
  );
}

function holdsTranslation(node: ts.Node): boolean {
  let found = false;
  walkSyntax(node, (part) => {
    if (ts.isTaggedTemplateExpression(part))
      found ||= TRANSLATED.has(part.tag.getText());
  });
  return found;
}

function throwsCopy(node: ts.Node): boolean {
  return (
    ts.isNewExpression(node) &&
    node.expression.getText() === 'Error' &&
    (node.arguments ?? []).some(holdsTranslation)
  );
}

function readsRawMessage(node: ts.Node): boolean {
  if (!ts.isPropertyAccessExpression(node) || node.name.text !== 'message')
    return false;
  const failure = node.expression;
  return ts.isCallExpression(failure)
    ? /(?:^|\.)error$/.test(failure.expression.getText())
    : ts.isPropertyAccessExpression(failure) && failure.name.text === 'error';
}

function elementRule(element: ts.JsxOpeningLikeElement): StateRule | undefined {
  const name = element.tagName.getText();
  if (name === 'Change')
    return attribute(element, 'errorBody') ? undefined : 'change';
  if (name === 'Empty')
    return attribute(element, 'subject')?.initializer?.getText() === '"locked"'
      ? 'private-copy'
      : undefined;
  if (name !== 'Failure' || attribute(element, 'read')) return undefined;
  return READ_ADVICE.test(attribute(element, 'body')?.getText() ?? '')
    ? 'failed-read'
    : undefined;
}

function drawsWaitAndEmpty(node: ts.Node): boolean {
  if (!ts.isFunctionDeclaration(node)) return false;
  let wait = false;
  let empty = false;
  walkSyntax(node, (part) => {
    if (!ts.isJsxOpeningLikeElement(part)) return;
    const name = part.tagName.getText();
    if (name === 'Empty') empty = true;
    if (name === 'Loading')
      wait ||= /page|section/.test(attribute(part, 'scope')?.getText() ?? '');
  });
  return wait && empty;
}

function ruleAt(node: ts.Node): StateRule | undefined {
  if (ts.isJsxOpeningLikeElement(node)) return elementRule(node);
  if (throwsCopy(node) || readsRawMessage(node)) return 'thrown-copy';
  return drawsWaitAndEmpty(node) ? 'empty-wait' : undefined;
}

export function stateFindings(
  source: SourceText
): readonly { readonly rule: StateRule; readonly line: number }[] {
  if (!inScope(source.path) || NOT_APP.test(source.path)) return [];
  const file = ts.createSourceFile(
    source.path,
    source.text,
    ts.ScriptTarget.Latest,
    true,
    source.path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const found: { rule: StateRule; line: number }[] = [];
  walkSyntax(file, (node) => {
    const rule = ruleAt(node);
    if (rule === undefined) return;
    const { line } = file.getLineAndCharacterOfPosition(node.getStart());
    found.push({ rule, line: line + 1 });
  });
  return found;
}

export function stateContractViolations(
  pkg: string,
  sources: readonly SourceText[],
  exceptions = STATE_CONTRACT_EXCEPTIONS
): readonly string[] {
  const used = new Set<string>();
  const violations = sources.flatMap((source) => {
    const path = `${pkg}/${source.path}`;
    return stateFindings({ path, text: source.text }).flatMap(
      ({ rule, line }) => {
        if (exceptions[path]?.[rule] === undefined)
          return [`${path}:${line} ${ADVICE[rule]}`];
        used.add(`${path} ${rule}`);
        return [];
      }
    );
  });
  const stale = Object.entries(exceptions)
    .filter(([path]) => path.startsWith(`${pkg}/`))
    .flatMap(([path, rules]) => Object.keys(rules).map((r) => `${path} ${r}`))
    .filter((entry) => !used.has(entry))
    .map((entry) => `${entry}: no longer needed in STATE_CONTRACT_EXCEPTIONS`);
  return [...violations, ...stale];
}
