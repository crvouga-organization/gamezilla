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
