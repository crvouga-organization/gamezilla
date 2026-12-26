type LiteralRule = {
  readonly name: string;
  readonly properties: RegExp;
  readonly literal: RegExp;
  readonly instead: string;
};

const LENGTH = /(?<![\w.-])(?:\d*\.)?\d*[1-9]\d*(?:\.\d+)?(?:px|rem)\b/;
const DURATION = /(?<![\w.-])\d+(?:\.\d+)?m?s\b/;
const EASING = /cubic-bezier\(|\bease(?:-in|-out|-in-out)?\b/;

const RULES: readonly LiteralRule[] = [
  {
    name: 'raw type size',
    properties: /^(?:font-size|line-height|letter-spacing)$/,
    literal: LENGTH,
    instead: '`var(--ui-font-size-*)` / `var(--ui-leading-*)`',
  },
  {
    name: 'raw font weight',
    properties: /^font-weight$/,
    literal: /^\d+$/,
    instead: '`var(--ui-font-weight-*)`',
  },
  {
    name: 'raw font face',
    properties: /^font-family$/,
    literal: /^(?!var\(|inherit$|initial$|unset$)/,
    instead: '`var(--ui-font-sans)` / `var(--ui-font-display)`',
  },
  {
    name: 'raw font shorthand',
    properties: /^font$/,
    literal: new RegExp(`${LENGTH.source}|(?<![\\w.-])[1-9]00\\b`),
    instead: 'the `--ui-text-*` variables',
  },
  {
    name: 'raw radius',
    properties: /^border(?:-[a-z]+)*-radius$/,
    literal: LENGTH,
    instead: '`var(--ui-radius-*)`',
  },
  {
    name: 'raw spacing',
    properties: /^(?:padding|margin|gap|row-gap|column-gap)(?:-[a-z-]+)?$/,
    literal: LENGTH,
    instead: '`var(--ui-space-*)`',
  },
  {
    name: 'raw motion',
    properties: /^(?:transition|animation)(?:-duration|-timing-function)?$/,
    literal: new RegExp(`${DURATION.source}|${EASING.source}`),
    instead: '`var(--ui-duration-*)` and `var(--ui-easing-*)`',
  },
  {
    name: 'raw container max-width',
    properties: /^max-(?:width|inline-size)$/,
    literal:
      /^(?:(?:3[2-9]\d|[4-9]\d{2}|[1-9]\d{3,})(?:\.\d+)?px|(?:[2-9]\d|[1-9]\d{2,})(?:\.\d+)?rem)$/,
    instead: '`var(--ui-max-width-*)`',
  },
];

function exempt(property: string, value: string): boolean {
  return property.startsWith('animation') && /\bsteps\(/.test(value);
}

const FONT_FACE = '@font-face';
const JS_WHITESPACE = /\s/;

function skipJsWhitespace(text: string, from: number): number {
  for (let index = from; index < text.length; index += 1) {
    if (!JS_WHITESPACE.test(text[index] ?? '')) return index;
  }
  return text.length;
}

function blankFontFaces(code: string): string {
  const parts: string[] = [];
  let cursor = 0;
  for (let step = 0; step < code.length; step += 1) {
    if (cursor >= code.length) break;
    const start = code.indexOf(FONT_FACE, cursor);
    if (start === -1) {
      parts.push(code.slice(cursor));
      cursor = code.length;
      break;
    }
    const open = skipJsWhitespace(code, start + FONT_FACE.length);
    if (code.charAt(open) !== '{') {
      parts.push(code.slice(cursor, start + FONT_FACE.length));
      cursor = start + FONT_FACE.length;
      continue;
    }
    const close = code.indexOf('}', open + 1);
    if (close === -1) {
      parts.push(code.slice(cursor));
      cursor = code.length;
      break;
    }
    parts.push(code.slice(cursor, start));
    parts.push(code.slice(start, close + 1).replace(/[^\n]/g, ' '));
    cursor = close + 1;
  }
  if (cursor < code.length) parts.push(code.slice(cursor));
  return parts.join('');
}

export function literalViolations(path: string, source: string): string[] {
  const out: string[] = [];
  const code = blankFontFaces(source);
  for (const match of code.matchAll(
    /(?:^|[;{])\s*([\w-]+)\s*:\s*([^;{}]+)(?=[;}]|$)/g
  )) {
    const property = (match[1] ?? '').toLowerCase();
    const value = (match[2] ?? '').trim().replace(/\s+/g, ' ');
    if (property.startsWith('--') || exempt(property, value)) continue;
    const rule = RULES.find(
      (r) => r.properties.test(property) && r.literal.test(value)
    );
    if (rule === undefined) continue;
    const at = match.index + match[0].indexOf(match[1] ?? '');
    const line = code.slice(0, at).split('\n').length;
    out.push(
      `${path}:${line}: ${rule.name} "${property}: ${value}" — use ${rule.instead}`
    );
  }
  return out;
}
