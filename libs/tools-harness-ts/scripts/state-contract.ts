import ts from 'typescript';
import { walkSyntax } from './bounded-walk';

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

const THROWS_ITS_COPY =
  'its operations still throw their own words; add errorBody and throw explained';

export const STATE_CONTRACT_EXCEPTIONS: Readonly<
  Record<string, Readonly<Partial<Record<StateRule, string>>>>
> = {
  'libs/friends-client-ts/src/friend-user-screen-content.tsx': {
    'empty-wait': 'one item, not a list: there is no row shape to wait with',
  },
  'libs/game-matchmaking-client-ts/src/matchmaking-screen-view.tsx': {
    change: THROWS_ITS_COPY,
  },
  'libs/game-matchmaking-client-ts/src/multiplayer-link-screen-view.tsx': {
    'failed-read': 'moves to read on Failure with the other game screens',
  },
  'libs/game-matchmaking-client-ts/src/multiplayer-status-view.tsx': {
    'empty-wait': 'one item, not a list: there is no row shape to wait with',
  },
  'libs/game-puzzle-client-ts/src/catalogue-load-stop.tsx': {
    change: THROWS_ITS_COPY,
  },
  'libs/game-puzzle-client-ts/src/catalogue-load.ts': {
    'thrown-copy':
      'a developer source view prints the reason a catalogue file failed',
  },
  'libs/game-puzzle-client-ts/src/content-attempt-restart.tsx': {
    change: THROWS_ITS_COPY,
    'thrown-copy': THROWS_ITS_COPY,
  },
  'libs/game-puzzle-client-ts/src/content-kept-positions.tsx': {
    change: THROWS_ITS_COPY,
    'thrown-copy': THROWS_ITS_COPY,
  },
  'libs/game-puzzle-client-ts/src/content-start-attempt.tsx': {
    'thrown-copy': THROWS_ITS_COPY,
  },
  'libs/game-puzzle-client-ts/src/puzzle-link-screen-view.tsx': {
    'empty-wait': 'one item, not a list: there is no row shape to wait with',
  },
  'libs/game-puzzle-client-ts/src/puzzle-review-screen-view.tsx': {
    'empty-wait': 'one item, not a list: there is no row shape to wait with',
  },
  'libs/game-puzzle-client-ts/src/use-content-create.tsx': {
    'thrown-copy': THROWS_ITS_COPY,
  },
  'libs/game-session-client-ts/src/game-frame-shell.tsx': {
    change: THROWS_ITS_COPY,
  },
  'libs/game-session-client-ts/src/game-history-screen-view.tsx': {
    'empty-wait': 'moves to read on Empty with the other game screens',
  },
  'libs/game-session-client-ts/src/notebook-notes.tsx': {
    change: THROWS_ITS_COPY,
  },
  'libs/puzzle-builder-client-ts/src/content-draft-playtest.tsx': {
    'thrown-copy': THROWS_ITS_COPY,
  },
  'libs/puzzle-draft-client-ts/src/use-content-copy-choice.tsx': {
    'thrown-copy': THROWS_ITS_COPY,
  },
  'libs/puzzle-draft-client-ts/src/use-draft-edit-history.tsx': {
    'thrown-copy': THROWS_ITS_COPY,
  },
  'libs/puzzle-pack-builder-client-ts/src/content-pack-items.tsx': {
    change: THROWS_ITS_COPY,
  },
  'libs/puzzle-pack-builder-client-ts/src/use-content-pack-edit.tsx': {
    'thrown-copy': THROWS_ITS_COPY,
  },
  'libs/puzzle-publication-client-ts/src/author-publication.tsx': {
    'thrown-copy': THROWS_ITS_COPY,
  },
  'libs/puzzle-workspace-client-ts/src/content-author-copies-list.tsx': {
    change: THROWS_ITS_COPY,
  },
  'libs/puzzle-workspace-client-ts/src/content-draft-history.tsx': {
    'thrown-copy': THROWS_ITS_COPY,
  },
  'libs/puzzle-workspace-client-ts/src/content-withdraw.tsx': {
    change: THROWS_ITS_COPY,
  },
  'libs/search-client-ts/src/search-screen-view.tsx': {
    'empty-wait':
      'the wait says it is searching, and a new search keeps the last results',
  },
};

const SCOPE = /^libs\/[\w-]+-client-ts\/src\/.*\.tsx?$/;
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
  return (
    ts.isPropertyAccessExpression(node) &&
    node.name.text === 'message' &&
    ts.isCallExpression(node.expression) &&
    /(?:^|\.)error$/.test(node.expression.expression.getText())
  );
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
  if (!SCOPE.test(source.path) || NOT_APP.test(source.path)) return [];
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
