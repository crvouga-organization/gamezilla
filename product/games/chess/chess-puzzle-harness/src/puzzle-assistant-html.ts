function isQuote(ch: string): boolean {
  return ch === '"' || ch === "'";
}

function findTagEnd(html: string, start: number): number {
  if (html.startsWith('<!--', start)) {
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

export function stripHtmlTags(html: string): string {
  let text = '';
  let resumeAt = 0;
  for (let i = 0; i < html.length; i += 1) {
    if (i < resumeAt) continue;
    const ch = html.charAt(i);
    if (ch === '<') {
      resumeAt = findTagEnd(html, i);
      continue;
    }
    text += ch;
  }
  return text;
}
