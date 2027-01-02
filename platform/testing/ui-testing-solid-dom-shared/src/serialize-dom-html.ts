const SHELL_ONLY_BODY_MAX = 4000;
const RAW_TEXT_TAGS = ['script', 'style'] as const;

function isAsciiWhitespace(code: number): boolean {
  return (
    code === 0x20 ||
    code === 0x09 ||
    code === 0x0a ||
    code === 0x0d ||
    code === 0x0c
  );
}

function isTagStartChar(code: number): boolean {
  return (
    (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x61 && code <= 0x7a) ||
    code === 0x2f ||
    code === 0x21 ||
    code === 0x3f
  );
}

function isTagNameDelimiter(html: string, index: number): boolean {
  if (index >= html.length) return true;
  const code = html.charCodeAt(index);
  return code === 0x3e || code === 0x2f || isAsciiWhitespace(code);
}

function matchesTagName(
  html: string,
  index: number,
  tagNameLower: string
): boolean {
  const end = index + tagNameLower.length;
  if (end > html.length || !isTagNameDelimiter(html, end)) return false;
  for (let offset = 0; offset < tagNameLower.length; offset += 1) {
    const code = html.charCodeAt(index + offset);
    const lower = code >= 0x41 && code <= 0x5a ? code + 32 : code;
    if (lower !== tagNameLower.charCodeAt(offset)) return false;
  }
  return true;
}

function findTagClose(html: string, start: number): number {
  let quote = 0;
  for (let i = start; i < html.length; i += 1) {
    const code = html.charCodeAt(i);
    if (quote !== 0) {
      if (code === quote) quote = 0;
      continue;
    }
    if (code === 0x22 || code === 0x27) {
      quote = code;
      continue;
    }
    if (code === 0x3e) return i;
  }
  return -1;
}

function skipRawTextElement(
  html: string,
  contentStart: number,
  tagNameLower: string
): number {
  let cursor = contentStart;
  while (cursor < html.length) {
    const closeStart = html.indexOf('</', cursor);
    if (closeStart === -1) return html.length;
    const nameStart = closeStart + 2;
    if (matchesTagName(html, nameStart, tagNameLower)) {
      const closeEnd = html.indexOf('>', nameStart + tagNameLower.length);
      return closeEnd === -1 ? html.length : closeEnd + 1;
    }
    cursor = nameStart;
  }
  return html.length;
}

function matchingRawTextTag(
  html: string,
  nameStart: number
): (typeof RAW_TEXT_TAGS)[number] | undefined {
  for (const tag of RAW_TEXT_TAGS) {
    if (matchesTagName(html, nameStart, tag)) return tag;
  }
  return undefined;
}

function advancePastMarkup(html: string, openIndex: number): number {
  if (html.startsWith('<!--', openIndex)) {
    if (html.startsWith('<!-->', openIndex)) return openIndex + 5;
    if (html.startsWith('<!--->', openIndex)) return openIndex + 6;
    const commentEnd = html.indexOf('-->', openIndex + 4);
    return commentEnd === -1 ? html.length : commentEnd + 3;
  }
  const closeIndex = findTagClose(html, openIndex + 1);
  if (closeIndex === -1) return html.length;
  const rawTag = matchingRawTextTag(html, openIndex + 1);
  if (rawTag !== undefined) {
    return skipRawTextElement(html, closeIndex + 1, rawTag);
  }
  return closeIndex + 1;
}

function extractBodyHtml(html: string): string {
  let bodyStart = -1;
  let bodyEnd = -1;
  let i = 0;
  while (i < html.length) {
    const openIndex = html.indexOf('<', i);
    if (openIndex === -1 || openIndex + 1 >= html.length) break;
    if (!isTagStartChar(html.charCodeAt(openIndex + 1))) {
      i = openIndex + 1;
      continue;
    }
    if (bodyStart === -1 && matchesTagName(html, openIndex + 1, 'body')) {
      const closeIndex = findTagClose(html, openIndex + 1);
      if (closeIndex === -1) break;
      bodyStart = closeIndex + 1;
      i = bodyStart;
      continue;
    }
    if (
      bodyStart !== -1 &&
      html.charCodeAt(openIndex + 1) === 0x2f &&
      matchesTagName(html, openIndex + 2, 'body')
    ) {
      const closeIndex = findTagClose(html, openIndex + 2);
      if (closeIndex === -1) break;
      bodyEnd = openIndex;
      i = closeIndex + 1;
      continue;
    }
    i = advancePastMarkup(html, openIndex);
  }
  if (bodyStart !== -1 && bodyEnd !== -1) {
    return html.slice(bodyStart, bodyEnd);
  }
  return html;
}

function extractVisibleText(html: string): string {
  const chunks: string[] = [];
  let i = 0;
  while (i < html.length) {
    const openIndex = html.indexOf('<', i);
    if (openIndex === -1) {
      chunks.push(html.slice(i));
      break;
    }
    if (openIndex > i) chunks.push(html.slice(i, openIndex));
    if (openIndex + 1 >= html.length) {
      chunks.push('<');
      break;
    }
    if (!isTagStartChar(html.charCodeAt(openIndex + 1))) {
      chunks.push('<');
      i = openIndex + 1;
      continue;
    }
    i = advancePastMarkup(html, openIndex);
  }
  return chunks
    .join('')
    .replace(/&nbsp;/gi, ' ')
    .replaceAll('\u00a0', ' ')
    .trim();
}

export function isBlankSnapshotHtml(html: string | undefined): boolean {
  if (html === undefined || html.trim() === '') return true;
  const bodyHtml = extractBodyHtml(html);
  const text = extractVisibleText(bodyHtml);
  if (text.length === 0) return true;
  if (bodyHtml.length < SHELL_ONLY_BODY_MAX && text.length < 8) return true;
  return false;
}
