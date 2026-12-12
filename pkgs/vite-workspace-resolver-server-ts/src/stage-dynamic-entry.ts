import type { Plugin } from 'vite';
import { walkDepthFirst } from './depth-first.ts';
import {
  dynamicEntryPreloadTags,
  type PreloadChunk,
} from './preload-dynamic-entry.ts';

type BundleOutput = PreloadChunk | { readonly type: 'asset' };

function staticClosure(
  bundle: Readonly<Record<string, BundleOutput>>,
  roots: readonly string[]
): string[] {
  const seen = new Set<string>();
  const found: string[] = [];
  walkDepthFirst([...roots].reverse(), (name) => {
    const chunk = bundle[name];
    if (seen.has(name) || chunk?.type !== 'chunk') return [];
    seen.add(name);
    found.push(name);
    return [...chunk.imports].reverse();
  });
  return found;
}

function dependenciesFirst(
  bundle: Readonly<Record<string, BundleOutput>>,
  chunks: readonly string[]
): string[] {
  const waiting = new Set(chunks);
  const ordered: string[] = [];
  const isReady = (name: string): boolean => {
    const chunk = bundle[name];
    return (
      chunk?.type === 'chunk' &&
      chunk.imports.every((dependency) => !waiting.has(dependency))
    );
  };
  for (let placed = 0; placed < chunks.length; placed++) {
    const next = [...waiting].find(isReady);
    if (next === undefined) throw new Error('Opening chunks import in a cycle');
    waiting.delete(next);
    ordered.push(next);
  }
  return ordered;
}

export function dynamicEntryStages(args: {
  readonly bundle: Readonly<Record<string, BundleOutput>>;
  readonly entry: string;
}): string[] {
  const chunks = Object.entries(args.bundle).flatMap(([name, output]) =>
    output.type === 'chunk' ? [{ name, output }] : []
  );
  const root = chunks.find(
    ({ output }) =>
      output.isDynamicEntry &&
      output.facadeModuleId?.endsWith(args.entry) === true
  );
  if (root === undefined) return [];
  const evaluated = new Set(
    staticClosure(
      args.bundle,
      chunks.filter(({ output }) => output.isEntry).map(({ name }) => name)
    )
  );
  evaluated.add(root.name);
  return dependenciesFirst(
    args.bundle,
    staticClosure(args.bundle, [root.name])
  ).filter((name) => !evaluated.has(name));
}

export function openingPreloads(args: {
  readonly bundle: Readonly<Record<string, BundleOutput>>;
  readonly entries: readonly string[];
  readonly html: string;
  readonly stages: readonly string[];
  readonly base: string;
}) {
  const seen = new Set(args.stages.map((file) => args.base + file));
  return args.entries.flatMap((entry) =>
    dynamicEntryPreloadTags({
      bundle: args.bundle,
      entry,
      base: args.base,
    }).filter((tag) => {
      const href = String(tag.attrs?.['href']);
      if (seen.has(href) || args.html.includes(`href="${href}"`)) return false;
      seen.add(href);
      return true;
    })
  );
}

export function stageDynamicEntry(
  entry: string,
  boot: readonly string[] = []
): Plugin {
  let base = '/';
  return {
    name: 'stage-dynamic-entry',
    apply: 'build',
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (ctx.bundle === undefined) return [];
        const stages = dynamicEntryStages({ bundle: ctx.bundle, entry });
        if (stages.length === 0) return [];
        const tags = openingPreloads({
          bundle: ctx.bundle,
          entries: [entry, ...boot],
          html,
          stages,
          base,
        });
        return [
          ...tags,
          {
            tag: 'meta',
            attrs: {
              name: 'opening-stages',
              content: stages.map((file) => `${base}${file}`).join(' '),
            },
            injectTo: 'head',
          },
        ];
      },
    },
  };
}
