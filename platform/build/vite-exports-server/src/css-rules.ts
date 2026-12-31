import { endAfter, rewritePieces } from './text-pieces.ts';

const RULE_GROUP = /^@(?:media|supports|layer|container|scope)\b/;
const LAYER = /^@layer\s+([\s\S]+)$/;
const NESTING: Readonly<Record<string, number>> = {
  '(': 1,
  '[': 1,
  '{': 1,
  ')': -1,
  ']': -1,
  '}': -1,
};

export type CssGroup = { readonly prelude: string };
export type CssRule = {
  readonly groups: readonly CssGroup[];
  readonly prelude: string;
  readonly declarations: string;
};
export type CssRules = {
  readonly rules: readonly CssRule[];
  readonly layers: readonly string[];
};

function endOfText(css: string, from: number, close: string): number {
  let escaped = false;
  for (let at = from; at < css.length; at++) {
    const character = css.charAt(at);
    if (escaped) escaped = false;
    else if (character === '\\') escaped = true;
    else if (character === close) return at + 1;
  }
  return css.length;
}

function isQuote(character: string): boolean {
  return character === '"' || character === "'";
}

function endOfAddress(css: string, from: number): number | undefined {
  for (let at = from; at < css.length; at++) {
    const character = css.charAt(at);
    if (isQuote(character)) return undefined;
    if (character.trim() !== '') return endOfText(css, at, ')');
  }
  return css.length;
}

function endOfCommentOrText(css: string, at: number): number | undefined {
  const character = css.charAt(at);
  if (isQuote(character)) return endOfText(css, at + 1, character);
  if (character === '\\') return at + 2;
  if (css.startsWith('/*', at)) return endAfter(css, '*/', at + 2);
  return css.startsWith('url(', at) ? endOfAddress(css, at + 4) : undefined;
}

function withoutComments(css: string): string {
  return rewritePieces(css, endOfCommentOrText, (piece) =>
    piece.startsWith('/*') ? '' : piece
  );
}

export function structureOf(css: string): string {
  return rewritePieces(css, endOfCommentOrText, (piece) =>
    '_'.repeat(piece.length)
  );
}

export function splitCss(css: string, separator: string): readonly string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  const structure = structureOf(css);
  for (let at = 0; at < structure.length; at++) {
    const character = structure.charAt(at);
    depth += NESTING[character] ?? 0;
    if (depth !== 0 || character !== separator) continue;
    parts.push(css.slice(from, at).trim());
    from = at + 1;
  }
  parts.push(css.slice(from).trim());
  return parts.filter(Boolean);
}

function layersNamed(
  prelude: string,
  groups: readonly CssGroup[]
): readonly string[] {
  const parents = groups.flatMap(
    (group) => LAYER.exec(group.prelude)?.[1] ?? []
  );
  return splitCss(LAYER.exec(prelude)?.[1] ?? '', ',').map((name) =>
    [...parents, name].join('.')
  );
}

export function readCss(source: string): CssRules {
  const css = withoutComments(source);
  const rules: CssRule[] = [];
  const layers = new Set<string>();
  let groups: readonly CssGroup[] = [];
  let open: { readonly prelude: string; readonly from: number } | undefined;
  let depth = 0;
  let from = 0;
  const openBlock = (prelude: string, at: number): void => {
    if (open !== undefined) depth++;
    else if (RULE_GROUP.test(prelude)) groups = [...groups, { prelude }];
    else open = { prelude, from: at };
  };
  const closeBlock = (at: number): void => {
    if (open === undefined) groups = groups.slice(0, -1);
    else if (depth > 0) depth--;
    else {
      const declarations = css.slice(open.from, at).trim();
      rules.push({ groups, prelude: open.prelude, declarations });
      open = undefined;
    }
  };
  for (const { 0: mark, index } of structureOf(css).matchAll(/[{};]/g)) {
    const prelude = css.slice(from, index).trim();
    from = index + 1;
    if (open === undefined)
      for (const name of layersNamed(prelude, groups)) layers.add(name);
    if (mark === '{') openBlock(prelude, from);
    if (mark === '}') closeBlock(index);
  }
  return { rules, layers: [...layers] };
}

function sharedGroups(
  before: readonly CssGroup[],
  after: readonly CssGroup[]
): number {
  const different = after.findIndex((group, index) => group !== before[index]);
  return different === -1 ? after.length : different;
}

export function writeCss({ rules, layers }: CssRules): string {
  let css = layers.length === 0 ? '' : `@layer ${layers.join(',')};`;
  let groups: readonly CssGroup[] = [];
  for (const rule of rules) {
    const shared = sharedGroups(groups, rule.groups);
    css += '}'.repeat(groups.length - shared);
    for (const { prelude } of rule.groups.slice(shared)) css += `${prelude}{`;
    css += `${rule.prelude}{${rule.declarations}}`;
    groups = rule.groups;
  }
  return css + '}'.repeat(groups.length);
}
