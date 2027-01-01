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
    name: 'raw keyline',
    properties:
      /^(?:border(?:-(?:top|right|bottom|left|inline|block|start|end|width))*|outline(?:-width|-offset)?)$/,
    literal: /(?<![\w.])-?(?:\d*\.)?\d*[1-9]\d*(?:\.\d+)?(?:px|rem)\b/,
    instead: '`var(--ui-ring-*)`',
  },
  {
    name: 'raw opacity',
    properties: /^(?:fill-|stroke-)?opacity$/,
    literal: /^0?\.\d*[1-9]\d*$/,
    instead: '`var(--ui-opacity-*)`',
  },
  {
    name: 'raw leading',
    properties: /^line-height$/,
    literal: /^(?:[1-9]\d*(?:\.\d+)?|0?\.\d*[1-9]\d*)$/,
    instead: '`var(--ui-line-height-*)`',
  },
  {
    name: 'raw tracking',
    properties: /^letter-spacing$/,
    literal: /[0-9]em\b/,
    instead: '`var(--ui-tracking-*)`',
  },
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
  for (const match of cssDeclarations(code)) {
    const property = match.property.toLowerCase();
    const value = match.value.trim().replace(/\s+/g, ' ');
    if (property.startsWith('--')) continue;
    const rule = RULES.find(
      (r) => r.properties.test(property) && r.literal.test(value)
    );
    if (rule === undefined) continue;
    const line = code.slice(0, match.propertyAt).split('\n').length;
    out.push(
      `${path}:${line}: ${rule.name} "${property}: ${value}" — use ${rule.instead}`
    );
  }
  return out;
}

const SHELL_REGION_NAMES = ['column', 'header', 'content'] as const;
const WIDTH_PREFIXES = ['max-', 'min-', ''] as const;
const WIDTH_PROPERTIES = ['width', 'inline-size'] as const;

export type CssDeclarationMatch = {
  readonly index: number;
  readonly end: number;
  readonly property: string;
  readonly propertyAt: number;
  readonly value: string;
};

function isCssWhitespace(ch: string | undefined): boolean {
  return ch !== undefined && /\s/.test(ch);
}

function skipCssWhitespace(code: string, from: number): number {
  for (let index = from; index < code.length; index += 1) {
    if (!isCssWhitespace(code[index])) return index;
  }
  return code.length;
}

function isDeclarationNameChar(ch: string | undefined): boolean {
  return ch !== undefined && /[\w-]/.test(ch);
}

function declarationNameEnd(code: string, from: number): number {
  for (let index = from; index < code.length; index += 1) {
    if (!isDeclarationNameChar(code[index])) return index;
  }
  return code.length;
}

function isDeclarationStop(ch: string | undefined): boolean {
  return ch === ';' || ch === '{' || ch === '}';
}

function declarationValueEnd(code: string, from: number): number {
  for (let index = from; index < code.length; index += 1) {
    if (isDeclarationStop(code[index])) return index;
  }
  return code.length;
}

function startsWithIgnoreCase(
  code: string,
  index: number,
  token: string
): boolean {
  if (index + token.length > code.length) return false;
  for (let offset = 0; offset < token.length; offset += 1) {
    const got = code[index + offset];
    const want = token[offset];
    if (got === undefined || want === undefined) return false;
    if (got.toLowerCase() !== want.toLowerCase()) return false;
  }
  return true;
}

export function hasMaterialMarker(code: string): boolean {
  const lower = code.toLowerCase();
  return (
    lower.includes('gradient(') ||
    lower.includes('box-shadow') ||
    lower.includes('drop-shadow(') ||
    lower.includes('--ui-elev-') ||
    lower.includes('--ui-finish-') ||
    lower.includes('--ui-drop-')
  );
}

function declarationValueAt(
  code: string,
  from: number,
  property: string,
  propertyAt: number
): Omit<CssDeclarationMatch, 'index'> | undefined {
  const whitespaceAt = from;
  const valueAt = skipCssWhitespace(code, from);
  const end = declarationValueEnd(code, valueAt);
  if (code[end] === '{') return undefined;
  if (end > valueAt) {
    return {
      end,
      property,
      propertyAt,
      value: code.slice(valueAt, end),
    };
  }
  if (end === whitespaceAt) return undefined;
  return {
    end,
    property,
    propertyAt,
    value: code.slice(end - 1, end),
  };
}

function declarationBodyAt(
  code: string,
  from: number
): Omit<CssDeclarationMatch, 'index'> | undefined {
  const propertyAt = skipCssWhitespace(code, from);
  const nameEnd = declarationNameEnd(code, propertyAt);
  if (nameEnd === propertyAt) return undefined;
  const colon = skipCssWhitespace(code, nameEnd);
  if (code[colon] !== ':') return undefined;
  return declarationValueAt(
    code,
    colon + 1,
    code.slice(propertyAt, nameEnd),
    propertyAt
  );
}

function declarationAt(
  code: string,
  index: number
): CssDeclarationMatch | undefined {
  if (index === 0) {
    const atStart = declarationBodyAt(code, 0);
    if (atStart !== undefined) return { index: 0, ...atStart };
  }
  const ch = code[index];
  if (ch !== ';' && ch !== '{') return undefined;
  const body = declarationBodyAt(code, index + 1);
  if (body === undefined) return undefined;
  return { index, ...body };
}

function nextScanIndex(index: number, end: number): number {
  return end > index ? end : index + 1;
}

export function cssDeclarations(code: string): CssDeclarationMatch[] {
  const out: CssDeclarationMatch[] = [];
  let index = 0;
  for (let step = 0; step < code.length; step += 1) {
    if (index >= code.length) break;
    const match = declarationAt(code, index);
    if (match === undefined) {
      index += 1;
      continue;
    }
    out.push(match);
    index = nextScanIndex(index, match.end);
  }
  return out;
}

function isQuote(ch: string | undefined): boolean {
  return ch === '"' || ch === "'";
}

function shellRegionNameAt(code: string, index: number): string | undefined {
  return SHELL_REGION_NAMES.find((candidate) =>
    startsWithIgnoreCase(code, index, candidate)
  );
}

function shellRegionSelectorEnd(
  code: string,
  start: number
): number | undefined {
  if (code[start] !== '[') return undefined;
  let index = skipCssWhitespace(code, start + 1);
  if (!startsWithIgnoreCase(code, index, 'data-region')) return undefined;
  index = skipCssWhitespace(code, index + 'data-region'.length);
  if (code[index] !== '=') return undefined;
  index = skipCssWhitespace(code, index + 1);
  if (!isQuote(code[index])) return undefined;
  index += 1;
  const name = shellRegionNameAt(code, index);
  if (name === undefined) return undefined;
  index += name.length;
  if (!isQuote(code[index])) return undefined;
  index = skipCssWhitespace(code, index + 1);
  if (code[index] !== ']') return undefined;
  return index + 1;
}

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9_]/.test(ch);
}

function hasWordBoundary(code: string, index: number): boolean {
  return isWordChar(code[index - 1]) !== isWordChar(code[index]);
}

function widthColonAt(
  code: string,
  index: number,
  limit: number
): number | undefined {
  if (!hasWordBoundary(code, index)) return undefined;
  for (const prefix of WIDTH_PREFIXES) {
    if (prefix.length > 0 && !startsWithIgnoreCase(code, index, prefix)) {
      continue;
    }
    const nameAt = index + prefix.length;
    for (const property of WIDTH_PROPERTIES) {
      if (!startsWithIgnoreCase(code, nameAt, property)) continue;
      const colon = skipCssWhitespace(code, nameAt + property.length);
      if (colon < limit && code[colon] === ':') return colon;
    }
  }
  return undefined;
}

function findWidthColon(code: string, from: number, limit: number): number {
  for (let index = from; index < limit; index += 1) {
    const colon = widthColonAt(code, index, limit);
    if (colon !== undefined) return colon;
  }
  return -1;
}

function nextShellIndex(
  code: string,
  index: number
): { readonly next: number; readonly hit: number | undefined } {
  if (code[index] !== '[') return { next: index + 1, hit: undefined };
  const selectorEnd = shellRegionSelectorEnd(code, index);
  if (selectorEnd === undefined) return { next: index + 1, hit: undefined };
  const brace = code.indexOf('{', selectorEnd);
  if (brace === -1) return { next: code.length, hit: undefined };
  const close = code.indexOf('}', brace + 1);
  const blockEnd = close === -1 ? code.length : close;
  const colon = findWidthColon(code, brace + 1, blockEnd);
  if (colon === -1) return { next: blockEnd, hit: undefined };
  return { next: colon + 1, hit: index };
}

export function shellRegionOverrideIndexes(code: string): number[] {
  const out: number[] = [];
  let index = 0;
  for (let step = 0; step < code.length; step += 1) {
    if (index >= code.length) break;
    const found = nextShellIndex(code, index);
    if (found.hit !== undefined) out.push(found.hit);
    index = nextScanIndex(index, found.next);
  }
  return out;
}
