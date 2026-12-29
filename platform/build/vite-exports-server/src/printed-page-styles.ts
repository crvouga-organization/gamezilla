import {
  type CssRule,
  type CssRules,
  readCss,
  splitCss,
  structureOf,
  writeCss,
} from './css-rules.ts';
import { walkDepthFirst } from './depth-first.ts';
import { readMarkup } from './printed-markup.ts';

const CUSTOM_PROPERTY = /--(?:[\w-]|\\.)+/g;
const CHOICE = /:(is|where|has)\(([^()]*)\)|:[\w-]+\([^()]*\)/g;
const SELECTOR_PART =
  /\[\s*([\w-]+)\s*(?:([~|^$*]?=)\s*("[^"]*"|'[^']*'|[^\]\s]+)[^\]]*)?\]|::?[\w-]+|([.#]?(?:[\w-]|\\.|[^\0-\x7f])+)|[\s>+~*&|]+/g;
const FONT_FACE = /@font-face\s*\{[^{}]*\}/g;
const ABSENT = '!';

function readMarkupText(text: string): string {
  return text
    .replaceAll('&quot;', '"')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

function attributeSelectors(name: string, value: string): readonly string[] {
  const either = [`[${name}]`, `[${name}=${value}]`];
  if (name === 'id') return [...either, `#${value}`];
  if (name !== 'class') return either;
  return [...either, ...value.split(/\s+/).map((part) => `.${part}`)];
}

function selectorsIn(tags: readonly string[]): readonly string[] {
  return tags.flatMap((tag) => {
    const name = /^<([a-z][\w-]*)/i.exec(tag)?.[1];
    if (name === undefined) return [];
    const attributes = tag.slice(name.length + 1);
    return [
      name.toLowerCase(),
      ...[...attributes.matchAll(/([^\s"=/>]+)(?:="([^"]*)")?/g)].flatMap(
        ([, attribute = '', value = '']) =>
          attributeSelectors(attribute, readMarkupText(value))
      ),
    ];
  });
}

function plainName(name: string): string {
  return name.replace(/\\(.)/g, '$1');
}

function attributeSelector(
  name: string,
  operator: string | undefined,
  value: string
): string {
  const text = /^["']/.test(value) ? value.slice(1, -1) : value;
  return operator === '=' ? `[${name}=${plainName(text)}]` : `[${name}]`;
}

function nameSelector(name: string): string {
  const plain = plainName(name);
  return /^[.#]/.test(name) ? plain : plain.toLowerCase();
}

function canMatch(selector: string, present: ReadonlySet<string>): boolean {
  const mark = (part: string): string => (present.has(part) ? '' : ABSENT);
  let rest = selector.replace(
    SELECTOR_PART,
    (part, ...groups: readonly (string | undefined)[]) => {
      const [attribute, operator, value = '', name] = groups;
      if (attribute !== undefined)
        return mark(attributeSelector(attribute, operator, value));
      if (name !== undefined) return mark(nameSelector(name));
      return part.startsWith(':') ? part : '';
    }
  );
  for (const _ of selector.matchAll(/\(/g))
    rest = rest.replace(CHOICE, (_part, choice, options = '') =>
      choice === undefined ||
      options.split(',').some((option: string) => !option.includes(ABSENT))
        ? ''
        : ABSENT
    );
  return !rest.includes(ABSENT);
}

function matchingRules(
  rules: readonly CssRule[],
  present: ReadonlySet<string>
): readonly CssRule[] {
  return rules.flatMap((rule) => {
    if (rule.prelude.startsWith('@')) return [rule];
    const selectors = splitCss(rule.prelude, ',').filter((selector) =>
      canMatch(selector, present)
    );
    return selectors.length === 0
      ? []
      : [{ ...rule, prelude: selectors.join(',') }];
  });
}

function propertiesIn(css: string): readonly string[] {
  return css.match(CUSTOM_PROPERTY) ?? [];
}

type Declaration = {
  readonly property: string | undefined;
  readonly css: string;
  readonly uses: readonly string[];
};

function readDeclaration(css: string): Declaration {
  const property = /^(--(?:[\w-]|\\.)+)\s*:/.exec(css)?.[1];
  return { property, css, uses: propertiesIn(css.slice(property?.length)) };
}

function styleDeclarations(rules: readonly CssRule[]): readonly Declaration[] {
  return rules
    .filter((rule) => !rule.prelude.startsWith('@'))
    .flatMap((rule) => splitCss(rule.declarations, ';').map(readDeclaration));
}

function reachable(
  from: readonly string[],
  next: (name: string) => readonly string[]
): ReadonlySet<string> {
  const reached = new Set<string>();
  walkDepthFirst(from, (name) => {
    if (reached.has(name)) return [];
    reached.add(name);
    return next(name);
  });
  return reached;
}

function propertiesInUse(
  declarations: readonly Declaration[],
  markup: string
): ReadonlySet<string> {
  const uses = Map.groupBy(declarations, ({ property }) => property);
  return reachable(
    [
      ...propertiesIn(markup),
      ...(uses.get(undefined) ?? []).flatMap((declaration) => declaration.uses),
    ],
    (name) => (uses.get(name) ?? []).flatMap((declaration) => declaration.uses)
  );
}

function rulesInUse(
  rules: readonly CssRule[],
  declarations: readonly Declaration[],
  markup: string
): readonly CssRule[] {
  const used = propertiesInUse(declarations, markup);
  const text = declarations.map(({ css }) => css).join(';');
  return rules.flatMap((rule) => {
    const [, atRule, name = ''] =
      /^@([\w-]+)\s*([\s\S]*)$/.exec(rule.prelude) ?? [];
    if (atRule === 'property') return used.has(name) ? [rule] : [];
    if (atRule === 'keyframes') return text.includes(name) ? [rule] : [];
    if (atRule !== undefined) return [];
    const kept = splitCss(rule.declarations, ';').filter((css) => {
      const { property } = readDeclaration(css);
      return property === undefined || used.has(property);
    });
    return kept.length === 0 ? [] : [{ ...rule, declarations: kept.join(';') }];
  });
}

function hasCharacterIn(range: string, text: string): boolean {
  const [from = '', to = from] = range.trim().slice(2).split('-');
  const first = Number.parseInt(from.replaceAll('?', '0'), 16);
  const last = Number.parseInt(to.replaceAll('?', 'F'), 16);
  return Array.from(text).some((character) => {
    const point = character.codePointAt(0) ?? 0;
    return point >= first && point <= last;
  });
}

export type PrintedPageFonts = {
  readonly faces: readonly string[];
  readonly others: readonly string[];
  readonly without: string;
};

type FontFaceRule = {
  readonly css: string;
  readonly family: string;
  readonly unicodeRange: string | undefined;
};

function readFontFace({ declarations }: CssRule): FontFaceRule {
  const values = new Map(
    splitCss(declarations, ';').map((css) => {
      const colon = css.indexOf(':');
      return [css.slice(0, colon).trim(), css.slice(colon + 1).trim()];
    })
  );
  const family = values.get('font-family') ?? '';
  return {
    css: `@font-face{${declarations}}`,
    family: `"${family.replace(/^["']|["']$/g, '')}"`,
    unicodeRange: values.get('unicode-range'),
  };
}

function facesInUse(
  faces: readonly FontFaceRule[],
  declarations: readonly Declaration[],
  words: string
): readonly FontFaceRule[] {
  const text =
    readMarkupText(words) +
    declarations.map(({ css }) => /^content:.*/.exec(css)?.[0] ?? '').join('');
  return faces.filter(
    ({ family, unicodeRange }) =>
      declarations.some(({ css }) => css.includes(family)) &&
      (unicodeRange === undefined ||
        unicodeRange.split(',').some((range) => hasCharacterIn(range, text)))
  );
}

function familyListsWithout(
  faces: readonly FontFaceRule[],
  declarations: readonly Declaration[]
): readonly string[] {
  const dropped = new Set(faces.map(({ family }) => family));
  const lists = new Map<string, string>();
  for (const { property, css } of declarations) {
    if (property === undefined) continue;
    const list = splitCss(css.slice(css.indexOf(':') + 1), ',');
    const rest = list.filter((family) => !dropped.has(family));
    if (rest.length < list.length)
      lists.set(property, `${property}:${rest.join(',')}`);
  }
  return [...lists.values()];
}

export function takeFontFaces(
  css: string,
  faces: ReadonlySet<string>
): { readonly css: string; readonly taken: readonly string[] } {
  const taken: string[] = [];
  let rest = '';
  let from = 0;
  for (const { 0: block, index } of structureOf(css).matchAll(FONT_FACE)) {
    const end = index + block.length;
    const [face] = readCss(css.slice(index, end)).rules.map(readFontFace);
    if (face === undefined || !faces.has(face.css)) continue;
    taken.push(face.css);
    rest += css.slice(from, index);
    from = end;
  }
  return { css: rest + css.slice(from), taken };
}

export type PrintedPageStyles = {
  readonly rules: string;
  readonly fonts: PrintedPageFonts;
};

export function printedPageStyles(args: {
  readonly stylesheets: readonly string[];
  readonly markup: string;
  readonly around: readonly string[];
  readonly withoutFonts: string;
}): PrintedPageStyles {
  const { rules, layers }: CssRules = readCss(args.stylesheets.join(''));
  const page = readMarkup(args.markup);
  const matching = matchingRules(
    rules,
    new Set([...args.around, ...selectorsIn(page.tags)])
  );
  const kept = rulesInUse(matching, styleDeclarations(matching), args.markup);
  const declarations = styleDeclarations(kept);
  const all = rules
    .filter((rule) => rule.prelude === '@font-face')
    .map(readFontFace);
  const faces = facesInUse(all, declarations, page.text);
  const lists = familyListsWithout(faces, declarations);
  return {
    rules: writeCss({ rules: kept, layers }),
    fonts: {
      faces: faces.map(({ css }) => css),
      others: all.filter((face) => !faces.includes(face)).map(({ css }) => css),
      without:
        lists.length === 0 ? '' : `${args.withoutFonts}{${lists.join(';')}}`,
    },
  };
}
