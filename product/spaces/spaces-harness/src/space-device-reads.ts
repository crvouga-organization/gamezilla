import { Handles } from '@product/test-ids-shared/handles';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  actorHtml,
  bringToFront,
} from '@product/test-world-harness/observations';

function probeLines(text: string): readonly string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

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

function stripHtmlTags(html: string): string {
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

export async function hiddenProbeText(
  s: ProductHarness,
  actorId: string,
  testId: string
): Promise<string> {
  try {
    await bringToFront(s, actorId);
    const html = (await actorHtml(s, actorId)) ?? '';
    const pattern = new RegExp(`data-testid="${testId}"[^>]*>([\\s\\S]*?)</`);
    return stripHtmlTags(pattern.exec(html)?.[1] ?? '').trim();
  } catch {
    return '';
  }
}

export async function presencePeople(
  s: ProductHarness,
  actorId: string
): Promise<readonly string[]> {
  return probeLines(
    await hiddenProbeText(s, actorId, Handles.spacePresencePeople)
  );
}
