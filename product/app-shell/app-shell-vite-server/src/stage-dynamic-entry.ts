import { walkDepthFirst } from '@platform/vite-exports-server/depth-first';
import type { Plugin } from 'vite';
import {
  dynamicEntryPreloadTags,
  findEntryChunk,
  modulePreloadTag,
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

function evaluatedAtStartup(
  bundle: Readonly<Record<string, BundleOutput>>
): string[] {
  return staticClosure(
    bundle,
    Object.entries(bundle).flatMap(([name, output]) =>
      output.type === 'chunk' && output.isEntry ? [name] : []
    )
  );
}

function entryChunkNames(
  bundle: Readonly<Record<string, BundleOutput>>,
  entries: readonly string[]
): string[] {
  return entries.flatMap((entry) => {
    const chunk = findEntryChunk(bundle, entry);
    return chunk === undefined ? [] : [chunk.fileName];
  });
}

export function chunksAtStart(
  bundle: Readonly<Record<string, BundleOutput>>,
  entries: readonly string[]
): string[] {
  return staticClosure(bundle, [
    ...evaluatedAtStartup(bundle),
    ...entryChunkNames(bundle, entries),
  ]);
}

export function dynamicEntryStages(args: {
  readonly bundle: Readonly<Record<string, BundleOutput>>;
  readonly entry: string;
  readonly boot?: readonly string[];
}): string[] {
  const root = Object.entries(args.bundle).find(
    ([, output]) =>
      output.type === 'chunk' &&
      output.isDynamicEntry &&
      output.facadeModuleId?.endsWith(args.entry) === true
  )?.[0];
  if (root === undefined) return [];
  const evaluated = new Set(evaluatedAtStartup(args.bundle));
  evaluated.add(root);
  const stagesOf = (roots: readonly string[]): string[] => {
    const stages = dependenciesFirst(
      args.bundle,
      staticClosure(args.bundle, roots)
    ).filter((name) => !evaluated.has(name));
    for (const name of stages) evaluated.add(name);
    return stages;
  };
  return [
    ...stagesOf([root]),
    ...stagesOf(entryChunkNames(args.bundle, args.boot ?? [])),
  ];
}

const STAGE_GROUP_CHARS = 96_000;

export function deferredEntryStages(args: {
  readonly bundle: Readonly<Record<string, BundleOutput>>;
  readonly entries: readonly string[];
  readonly after: readonly string[];
}): string[][] {
  const evaluated = new Set([
    ...evaluatedAtStartup(args.bundle),
    ...args.after,
  ]);
  const pending = dependenciesFirst(
    args.bundle,
    staticClosure(args.bundle, entryChunkNames(args.bundle, args.entries))
  ).filter((name) => !evaluated.has(name));
  const groups: string[][] = [];
  const styles = new Set<string>();
  let filled = STAGE_GROUP_CHARS;
  for (const name of pending) {
    const chunk = args.bundle[name];
    if (chunk?.type !== 'chunk') continue;
    const size = chunk.code?.length ?? 0;
    const files = [name];
    for (const path of chunk.viteMetadata?.importedCss ?? []) {
      if (styles.has(path)) continue;
      styles.add(path);
      files.push(path);
    }
    const group = groups.at(-1);
    if (group === undefined || filled + size > STAGE_GROUP_CHARS) {
      groups.push(files);
      filled = size;
    } else {
      group.push(...files);
      filled += size;
    }
  }
  return groups;
}

const EARLY_STAGE_BYTES = 512 * 1024;

export function openingPreloads(args: {
  readonly bundle: Readonly<Record<string, BundleOutput>>;
  readonly entries: readonly string[];
  readonly html: string;
  readonly stages: readonly string[];
  readonly base: string;
}) {
  const seen = new Set(args.stages.map((file) => args.base + file));
  const tags = args.entries.flatMap((entry) =>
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
  let remaining = EARLY_STAGE_BYTES;
  for (const name of new Set(args.stages)) {
    const url = args.base + name;
    if (args.html.includes(`href="${url}"`)) continue;
    const output = args.bundle[name];
    if (output?.type !== 'chunk' || output.code === undefined) break;
    remaining -= Buffer.byteLength(output.code);
    if (remaining < 0) break;
    tags.push(modulePreloadTag(url));
  }
  return tags;
}

export const OPENING_STYLES_META = 'opening-styles';

function stageTag(name: string, content: string) {
  return {
    tag: 'meta',
    attrs: { name, content },
    injectTo: 'head' as const,
  };
}

export function stageDynamicEntry(
  entry: string,
  boot: readonly string[] = [],
  deferred: Readonly<Record<string, readonly string[]>> = {}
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
        const bundle = ctx.bundle;
        if (bundle === undefined) return [];
        const stages = dynamicEntryStages({ bundle, entry, boot });
        if (stages.length === 0) return [];
        const tags = openingPreloads({
          bundle,
          entries: [entry, ...boot],
          html,
          stages,
          base,
        });
        const urls = (files: readonly string[]): string =>
          files.map((file) => `${base}${file}`).join(',');
        return [
          ...tags,
          stageTag(
            'opening-stages',
            stages.map((file) => `${base}${file}`).join(' ')
          ),
          stageTag(
            OPENING_STYLES_META,
            tags
              .filter((tag) => tag.attrs?.['as'] === 'style')
              .map((tag) => String(tag.attrs?.['href']))
              .join(' ')
          ),
          ...Object.entries(deferred).map(([name, entries]) =>
            stageTag(
              `staged:${name}`,
              deferredEntryStages({ bundle, entries, after: stages })
                .map(urls)
                .join(' ')
            )
          ),
        ];
      },
    },
  };
}
