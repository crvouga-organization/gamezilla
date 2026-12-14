import { walkDepthFirst } from '@pkgs/vite-exports-server-ts/depth-first';
import type { HtmlTagDescriptor, Plugin } from 'vite';

export type PreloadChunk = {
  readonly type: 'chunk';
  readonly fileName: string;
  readonly moduleIds?: readonly string[];
  readonly facadeModuleId: string | null;
  readonly isEntry: boolean;
  readonly isDynamicEntry: boolean;
  readonly imports: readonly string[];
  readonly code?: string;
  readonly viteMetadata?:
    | { readonly importedCss: ReadonlySet<string> }
    | undefined;
};

type BundleOutput = PreloadChunk | { readonly type: 'asset' };

function isChunk(output: BundleOutput | undefined): output is PreloadChunk {
  return output !== undefined && output.type === 'chunk';
}

function staticClosure(
  bundle: Readonly<Record<string, BundleOutput>>,
  root: PreloadChunk
): PreloadChunk[] {
  const seen = new Set<string>([root.fileName]);
  const closure: PreloadChunk[] = [];
  walkDepthFirst([...root.imports].reverse(), (name) => {
    if (seen.has(name)) return [];
    seen.add(name);
    const chunk = bundle[name];
    if (!isChunk(chunk) || chunk.isEntry) return [];
    closure.push(chunk);
    return [...chunk.imports].reverse();
  });
  return closure;
}

export function findEntryChunk(
  bundle: Readonly<Record<string, BundleOutput>>,
  entry: string
): PreloadChunk | undefined {
  let implementation: PreloadChunk | undefined;
  for (const output of Object.values(bundle)) {
    if (!isChunk(output)) continue;
    if (output.isDynamicEntry && output.facadeModuleId?.endsWith(entry))
      return output;
    if (
      output.facadeModuleId === null &&
      output.moduleIds?.some((id) => id.endsWith(entry))
    )
      implementation ??= output;
  }
  return implementation;
}

export function modulePreloadTag(href: string): HtmlTagDescriptor {
  return {
    tag: 'link',
    attrs: { rel: 'modulepreload', crossorigin: true, href },
    injectTo: 'head',
  };
}

export function dynamicEntryPreloadTags(args: {
  readonly bundle: Readonly<Record<string, BundleOutput>>;
  readonly entry: string;
  readonly base: string;
}): HtmlTagDescriptor[] {
  const root = findEntryChunk(args.bundle, args.entry);
  if (root === undefined) return [];
  const chunks = [root, ...staticClosure(args.bundle, root)];
  const styles = new Set(
    chunks.flatMap((chunk) => [...(chunk.viteMetadata?.importedCss ?? [])])
  );
  return [
    ...chunks.map((chunk) => modulePreloadTag(args.base + chunk.fileName)),
    ...[...styles].map((file) => ({
      tag: 'link',
      attrs: {
        rel: 'preload',
        as: 'style',
        crossorigin: true,
        href: `${args.base}${file}`,
      },
      injectTo: 'head' as const,
    })),
  ];
}

export function preloadDynamicEntry(entry: string): Plugin {
  let base = '/';
  return {
    name: 'preload-dynamic-entry',
    apply: 'build',
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (ctx.bundle === undefined) return [];
        return dynamicEntryPreloadTags({
          bundle: ctx.bundle,
          entry,
          base,
        }).filter(
          (tag) => !html.includes(`href="${String(tag.attrs?.['href'])}"`)
        );
      },
    },
  };
}
