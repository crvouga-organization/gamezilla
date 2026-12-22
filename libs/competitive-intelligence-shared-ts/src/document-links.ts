import { fragmentOf, type Page } from './markdown-text';

const LINK = /\]\(([^)\s]+)\)/g;
const HEADING = /^#{1,4} (.+)$/gm;

function resolvePath(from: string, target: string): string {
  const parts = from.split('/').slice(0, -1);
  for (const part of target.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.' && part !== '') parts.push(part);
  }
  return parts.join('/');
}

export function brokenLinks(
  pages: readonly Page[],
  exists: (path: string) => boolean
): string[] {
  const anchors = new Map(
    pages.map((entry) => [
      entry.path,
      new Set(
        [...entry.text.matchAll(HEADING)].map((match) =>
          fragmentOf(match[1] ?? '')
        )
      ),
    ])
  );
  return pages.flatMap((entry) =>
    [...entry.text.matchAll(LINK)].flatMap((match) => {
      const raw = match[1] ?? '';
      if (/^[a-z]+:/.test(raw)) return [];
      const [file = '', fragment] = raw.split('#');
      const path = file === '' ? entry.path : resolvePath(entry.path, file);
      const known = anchors.get(path);
      if (known === undefined)
        return exists(path) ? [] : [`${entry.path}: ${raw} does not exist`];
      return fragment === undefined || known.has(fragment)
        ? []
        : [`${entry.path}: ${raw} has no such record`];
    })
  );
}
