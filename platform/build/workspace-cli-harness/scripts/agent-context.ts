// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { isSpecPath } from '@platform/conformance-shared/spec-paths';
import { inPath, isSource } from './agent-files';
import { graph, traverse } from './agent-graph';
import type { Options, Report } from './agent-output';
import { definitions } from './agent-symbols';

export const testFile = /\.(?:test|spec)\.[cm]?tsx?$/;

function matches(files: string[], o: Options) {
  const terms = [
    ...new Set(o.query.toLowerCase().split(/\s+/).filter(Boolean)),
  ];
  return files
    .flatMap((path) => {
      if (!isSource(path) || !inPath(path, o.path) || testFile.test(path))
        return [];
      const text = readFileSync(path, 'utf8');
      const lower = text.toLowerCase();
      const score = terms.reduce(
        (n, t) =>
          n +
          Number(path.toLowerCase().includes(t)) * 3 +
          Number(lower.includes(t)),
        0
      );
      if (!score) return [];
      const index = text
        .split('\n')
        .findIndex((line) =>
          terms.every((t) => line.toLowerCase().includes(t))
        );
      const line =
        index < 0
          ? path
          : `${path}:${index + 1} ${text.split('\n')[index]?.trim()}`;
      return [{ path, score, line }];
    })
    .sort((a, b) => b.score - a.score);
}

function documentation(files: string[], query: string) {
  const words = query.toLowerCase().split(/\s+/);
  return files.flatMap((path) => {
    const feature = path.endsWith('.feature') && isSpecPath(path);
    if (!feature && !/^(?:docs\/[^/]+\.md|[A-Z]+\.md)$/.test(path)) return [];
    const lines = readFileSync(path, 'utf8').split('\n');
    const i = lines.findIndex((line) =>
      words.every((w) => line.toLowerCase().includes(w))
    );
    return i < 0 ? [] : [`${path}:${i + 1} ${lines[i]?.trim()}`];
  });
}

function related(files: string[], first: string, o: Options) {
  const rows: string[] = [];
  const { imports, reverse } = graph(files);
  if (o.tests) {
    for (const [p, d] of traverse(reverse, first, o.depth))
      if (testFile.test(p)) rows.push(`test? d${d} ${p}`);
  }
  const edges = imports.get(first) ?? [];
  if (edges.length) rows.push('imports ' + edges.join(' '));
  return rows;
}
export function context(o: Options, files: string[]): Report {
  if (!o.query) throw new Error('Expected a topic or symbol');
  const ranked = matches(files, o);
  const hits = definitions(
    ranked.map((r) => r.path),
    o
  );
  const first = hits[0]?.path ?? ranked[0]?.path;
  const rows: string[] = [];
  rows.push(...previews(hits));
  if (!hits.length && ranked[0]) rows.push(ranked[0].line);
  if (first) rows.push(...related(files, first, o));
  if (o.docs) rows.push(...documentation(files, o.query));
  const seen = new Set(hits.map((h) => h.path));
  if (first) seen.add(first);
  for (const r of ranked) if (!seen.has(r.path)) rows.push(r.line);
  return { rows, note: 'Ranked matches. Edges from top file only.' };
}
function previews(hits: ReturnType<typeof definitions>) {
  const rows: string[] = [];
  if (hits.length === 1 && hits[0]) {
    const lines = hits[0].body.split('\n');
    rows.push(
      hits[0].line +
        ' ' +
        lines.slice(0, 8).join('\n') +
        (lines.length > 8 ? ' … (use symbol)' : '')
    );
  } else rows.push(...hits.map((h) => h.line + ' ' + h.name));
  return rows;
}
