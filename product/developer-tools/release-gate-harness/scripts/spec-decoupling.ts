import {
  isSpecPath,
  productSpecFileAt,
} from '@platform/conformance-shared/spec-paths';
import { declaredSourceFolders } from './spec-location';

export const ALLOWED_TAG_PREFIXES: readonly string[] = [
  '@domain:',
  '@regression:',
];

export const ALLOWED_EXACT_TAGS: readonly string[] = ['@synthetic'];

function tagAllowed(tag: string): boolean {
  return (
    ALLOWED_EXACT_TAGS.includes(tag) ||
    ALLOWED_TAG_PREFIXES.some((prefix) => tag.startsWith(prefix))
  );
}

export type SpecText = {
  readonly path: string;
  readonly text: string;
};

type Rule = { readonly what: string; readonly pattern: RegExp };

const SOURCE_EXTENSIONS =
  'tsx?|jsx?|mjs|cjs|json|md|sql|ya?ml|toml|sh|feature|qnt|dmn|als|html|css';

const RULES: readonly Rule[] = [
  {
    what: 'a workspace package',
    pattern: /@(?:pkgs|libs|apps|product|platform)\/[\w./-]*/g,
  },
  {
    what: 'a repo directory',
    pattern:
      /(?<![\w./@-])(?:apps|libs|pkgs|platform|product|tools|docs|specs|src|tests|scripts|node_modules)\/[\w./<>-]*/g,
  },
  {
    what: 'a source file',
    pattern: new RegExp(
      `(?<![\\w.])[\\w./-]*[\\w-]\\.(?:${SOURCE_EXTENSIONS})(?![\\w.])`,
      'g'
    ),
  },
];

function tagProblems(path: string, lines: readonly string[]): string[] {
  const out: string[] = [];
  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('@')) continue;
    for (const tag of trimmed.split(/\s+/)) {
      if (tag.startsWith('#')) break;
      if (tagAllowed(tag)) continue;
      out.push(
        `${path}:${String(index + 1)}: D1 tag ${tag} is not traceability (${[...ALLOWED_TAG_PREFIXES, ...ALLOWED_EXACT_TAGS].join(', ')}) — where a scenario can run belongs beside its bindings, not in the spec`
      );
    }
  }
  return out;
}

function isQntSourcesLine(path: string, line: string): boolean {
  return path.endsWith('.qnt') && declaredSourceFolders(line).length > 0;
}

function lineRuleProblems(path: string, index: number, line: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const rule of RULES) {
    for (const match of line.matchAll(rule.pattern)) {
      const found = match[0].replace(/\.+$/, '');
      if ([...seen].some((earlier) => earlier.includes(found))) continue;
      seen.add(found);
      out.push(
        `${path}:${String(index + 1)}: D1 names ${rule.what} "${found}" — specs never point at code; say it in product words`
      );
    }
  }
  return out;
}

function textProblems(path: string, lines: readonly string[]): string[] {
  return lines.flatMap((line, index) =>
    isQntSourcesLine(path, line) ? [] : lineRuleProblems(path, index, line)
  );
}

function withoutProductMapTraceability(
  path: string,
  lines: readonly string[]
): readonly string[] {
  const productFile = productSpecFileAt(path);
  if (productFile === 'journeys.yaml') {
    return lines.map((line) => {
      const source = /^\s*-\s+(\S+)/.exec(line)?.[1] ?? '';
      return isSpecPath(source) || source.startsWith('docs/') ? '' : line;
    });
  }
  if (productFile !== 'product.machine.json') return lines;
  let sourceIndent: number | undefined;
  return lines.map((line) => {
    if (sourceIndent !== undefined) {
      if (
        line.trim().startsWith(']') &&
        line.length - line.trimStart().length === sourceIndent
      )
        sourceIndent = undefined;
      return '';
    }
    if (/^\s*"source": \[/.test(line)) {
      if (!line.includes(']'))
        sourceIndent = line.length - line.trimStart().length;
      return '';
    }
    return line;
  });
}

export function decouplingProblems(
  files: readonly SpecText[]
): readonly string[] {
  return files.flatMap((file) => {
    const lines = withoutProductMapTraceability(
      file.path,
      file.text.split('\n')
    );
    return [
      ...(file.path.endsWith('.feature') ? tagProblems(file.path, lines) : []),
      ...textProblems(file.path, lines),
    ];
  });
}
