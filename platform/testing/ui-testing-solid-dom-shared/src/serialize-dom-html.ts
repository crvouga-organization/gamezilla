const SHELL_ONLY_BODY_MAX = 4000;
const RAW_TEXT_TAGS = ['script', 'style'] as const;

function isQuote(ch: string): boolean {
  return ch === '"' || ch === "'";
}

function isAsciiWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';
}

function isTagBoundary(ch: string): boolean {
  return ch === '' || ch === '>' || ch === '/' || isAsciiWhitespace(ch);
}

function matchesAsciiWord(html: string, start: number, word: string): boolean {
  if (start + word.length > html.length) return false;
  for (let i = 0; i < word.length; i += 1) {
    const code = html.charCodeAt(start + i);
    const lower = code >= 65 && code <= 90 ? code + 32 : code;
    if (lower !== word.charCodeAt(i)) return false;
  }
  return true;
}

function matchOpeningTag(
  html: string,
  start: number,
  tagName: string
): boolean {
  return (
    matchesAsciiWord(html, start + 1, tagName) &&
    isTagBoundary(html.charAt(start + 1 + tagName.length))
  );
}

function matchClosingTag(
  html: string,
  start: number,
  tagName: string
): boolean {
  return (
    html.charAt(start + 1) === '/' &&
    matchesAsciiWord(html, start + 2, tagName) &&
    isTagBoundary(html.charAt(start + 2 + tagName.length))
  );
}

function findTagEnd(html: string, start: number): number {
  if (html.startsWith('<!--', start)) {
    if (html.startsWith('<!-->', start)) return start + 5;
    if (html.startsWith('<!--->', start)) return start + 6;
    const close = html.indexOf('-->', start + 4);
    return close === -1 ? html.length : close + 3;
  }
  let quote = '';
  for (let i = start + 1; i < html.length; i += 1) {
    const ch = html.charAt(i);
    if (quote !== '') {
      if (ch === quote) quote = '';
      continue;
    }
    if (isQuote(ch)) quote = ch;
    else if (ch === '>') return i + 1;
  }
  return html.length;
}

function findRawTextElementEnd(
  html: string,
  contentStart: number,
  tagName: string
): number {
  for (let i = contentStart; i < html.length; i += 1) {
    if (html.charAt(i) === '<' && matchClosingTag(html, i, tagName)) {
      return findTagEnd(html, i);
    }
  }
  return html.length;
}

function skipMarkupAt(html: string, start: number): number {
  if (html.charAt(start + 1) === '<') return start + 1;
  for (const tagName of RAW_TEXT_TAGS) {
    if (matchOpeningTag(html, start, tagName)) {
      const openEnd = findTagEnd(html, start);
      return findRawTextElementEnd(html, openEnd, tagName);
    }
  }
  return findTagEnd(html, start);
}

function findClosedTagEnd(html: string, start: number): number {
  const end = findTagEnd(html, start);
  return end > start && html.charAt(end - 1) === '>' ? end : -1;
}

function findBodyContentStart(html: string): number {
  let resumeAt = 0;
  for (let i = 0; i < html.length; i += 1) {
    if (i < resumeAt || html.charAt(i) !== '<') continue;
    if (matchOpeningTag(html, i, 'body')) return findClosedTagEnd(html, i);
    resumeAt = skipMarkupAt(html, i);
  }
  return -1;
}

function findLastBodyCloseStart(html: string, contentStart: number): number {
  let lastCloseStart = -1;
  let resumeAt = contentStart;
  for (let i = contentStart; i < html.length; i += 1) {
    if (i < resumeAt || html.charAt(i) !== '<') continue;
    if (matchClosingTag(html, i, 'body')) {
      const closeEnd = findClosedTagEnd(html, i);
      if (closeEnd !== -1) lastCloseStart = i;
      resumeAt = closeEnd === -1 ? html.length : closeEnd;
      continue;
    }
    resumeAt = skipMarkupAt(html, i);
  }
  return lastCloseStart;
}

function extractBodyHtml(html: string): string {
  const bodyContentStart = findBodyContentStart(html);
  if (bodyContentStart === -1) return html;
  const lastBodyCloseStart = findLastBodyCloseStart(html, bodyContentStart);
  return lastBodyCloseStart === -1
    ? html
    : html.slice(bodyContentStart, lastBodyCloseStart);
}

function stripSnapshotMarkup(html: string): string {
  let text = '';
  let resumeAt = 0;
  for (let i = 0; i < html.length; i += 1) {
    if (i < resumeAt) continue;
    const ch = html.charAt(i);
    if (ch === '<') {
      resumeAt = skipMarkupAt(html, i);
      continue;
    }
    text += ch;
  }
  return text;
}

function normalizeSnapshotWhitespace(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replaceAll('\u00a0', ' ')
    .trim();
}

export function isBlankSnapshotHtml(html: string | undefined): boolean {
  if (html === undefined || html.trim() === '') return true;
  const bodyHtml = extractBodyHtml(html);
  const text = normalizeSnapshotWhitespace(stripSnapshotMarkup(bodyHtml));
  if (text.length === 0) return true;
  if (bodyHtml.length < SHELL_ONLY_BODY_MAX && text.length < 8) return true;
  return false;
}
