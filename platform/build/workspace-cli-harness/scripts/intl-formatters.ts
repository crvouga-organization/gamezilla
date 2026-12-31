import ts from 'typescript';
import { walkSyntax } from './bounded-walk';
import { unwrap } from './determinism-path-resolver';

export const INTL_FORMATTER_HELPER =
  'platform/i18n/intl-format-client/src/intl-format.ts';

const FORMATTERS: ReadonlySet<string> = new Set([
  'Collator',
  'DateTimeFormat',
  'DisplayNames',
  'DurationFormat',
  'ListFormat',
  'NumberFormat',
  'PluralRules',
  'RelativeTimeFormat',
  'Segmenter',
]);

export type IntlFormatterException = {
  readonly path: string;
  readonly reason: string;
};

export const INTL_FORMATTER_EXCEPTIONS: readonly IntlFormatterException[] = [
  {
    path: 'product/profile/profile-client/src/social-activity-timeline.ts',
    reason:
      'keeps its own bounded per-locale cache; move it onto the helper when the timeline is next changed',
  },
  {
    path: 'product/app-shell/app-shell-harness/src/billing-gestures.ts',
    reason:
      'test harness that formats a price once per journey step; it has no client UI dependency to reach the helper',
  },
  {
    path: 'platform/policy/policy-shared/src/quota-window.ts',
    reason:
      'zero-dependency isomorphic package; it already keeps one formatter per time zone',
  },
];

function isIntlReceiver(node: ts.Expression): boolean {
  const inner = unwrap(node);
  if (ts.isIdentifier(inner)) return inner.text === 'Intl';
  return (
    ts.isPropertyAccessExpression(inner) &&
    inner.name.text === 'Intl' &&
    ts.isIdentifier(inner.expression) &&
    inner.expression.text === 'globalThis'
  );
}

function formatterName(
  node: ts.NewExpression | ts.CallExpression
): string | undefined {
  const callee = unwrap(node.expression);
  if (!ts.isPropertyAccessExpression(callee)) return undefined;
  if (!isIntlReceiver(callee.expression)) return undefined;
  return FORMATTERS.has(callee.name.text) ? callee.name.text : undefined;
}

function constructions(
  path: string,
  text: string
): readonly { readonly line: number; readonly name: string }[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const found: { line: number; name: string }[] = [];
  walkSyntax(source, (node) => {
    if (!ts.isNewExpression(node) && !ts.isCallExpression(node)) return;
    const name = formatterName(node);
    if (name !== undefined)
      found.push({
        line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
        name,
      });
  });
  return found;
}

function message(path: string, line: number, name: string): string {
  return `${path}:${line}: constructs Intl.${name} — building a formatter loads locale data and takes milliseconds: inside a function every call pays for it, at the top of a file every start of the app does. Use the cached helpers in @platform/intl-format-client/intl-format (dateTimeFormat, numberFormat, pluralRules, collator, relativeTimeFormat, listFormat, segmenter), which build one formatter per locale and options at its first use`;
}

export function intlFormatterViolations(
  files: readonly { readonly path: string; readonly text: string }[],
  exceptions: readonly IntlFormatterException[] = INTL_FORMATTER_EXCEPTIONS
): readonly string[] {
  const out: string[] = [];
  for (const file of files) {
    if (file.path === INTL_FORMATTER_HELPER || !file.text.includes('Intl'))
      continue;
    const found = constructions(file.path, file.text);
    const excepted = exceptions.some((entry) => entry.path === file.path);
    if (excepted && found.length === 0)
      out.push(
        `${file.path}: stale Intl formatter exception — the file no longer constructs a formatter; remove it from INTL_FORMATTER_EXCEPTIONS in platform/build/workspace-cli-harness/scripts/intl-formatters.ts`
      );
    if (excepted) continue;
    for (const { line, name } of found)
      out.push(message(file.path, line, name));
  }
  return out;
}
