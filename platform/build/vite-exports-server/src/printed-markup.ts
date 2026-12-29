import { endAfter, rewritePieces } from './text-pieces.ts';

export type PrintedMarkup = {
  readonly tags: readonly string[];
  readonly text: string;
};

function endOfTag(markup: string, start: number): number | undefined {
  if (markup.startsWith('<!--', start))
    return endAfter(markup, '-->', start + 4);
  if (!/^<[a-z/!]/i.test(markup.slice(start, start + 2))) return undefined;
  let quoted = false;
  for (let at = start; at < markup.length; at++) {
    const character = markup.charAt(at);
    if (character === '"') quoted = !quoted;
    else if (character === '>' && !quoted) return at + 1;
  }
  return markup.length;
}

export function readMarkup(markup: string): PrintedMarkup {
  const tags: string[] = [];
  const text = rewritePieces(markup, endOfTag, (tag) => {
    tags.push(tag);
    return '';
  });
  return { tags, text };
}
