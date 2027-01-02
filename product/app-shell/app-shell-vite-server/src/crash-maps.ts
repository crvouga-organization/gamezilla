// @io-wall-ok filesystem
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { slashPath } from '@platform/os-shared/slash-path';
import type { Plugin } from 'vite';

type KeptMap = {
  readonly lines: number;
  readonly mappings: string;
  readonly modules?: Readonly<Record<string, number>>;
  readonly sources: readonly string[];
};

const countLines = (code: string): number => code.split('\n').length;

function moduleSizes(
  repoRoot: string,
  modules: Readonly<Record<string, { readonly renderedLength: number }>>
): Readonly<Record<string, number>> {
  return Object.fromEntries(
    Object.entries(modules).map(([id, { renderedLength }]) => [
      slashPath(relative(repoRoot, id)),
      renderedLength,
    ])
  );
}

function workerMap(source: string | Uint8Array): Omit<KeptMap, 'lines'> {
  const parsed: unknown = JSON.parse(
    typeof source === 'string' ? source : new TextDecoder().decode(source)
  );
  const field = (key: string): unknown =>
    typeof parsed === 'object' && parsed !== null
      ? Reflect.get(parsed, key)
      : undefined;
  const mappings = field('mappings');
  const sources = field('sources');
  if (typeof mappings !== 'string' || !Array.isArray(sources))
    throw new Error('Malformed worker source map');
  return { mappings, sources: sources.map(String) };
}

/**
 * Keeps the source maps of a release out of the files people download and in a
 * folder of their own, so a crash can be read as source positions. Goes before
 * the plugin that lists the finished files.
 */
export function crashMaps(options: {
  readonly mapsDir: string | undefined;
  readonly repoRoot: string;
}): readonly Plugin[] {
  const mapsDir = options.mapsDir?.trim();
  if (!mapsDir) return [];
  const kept = new Map<string, KeptMap>();
  let outDir = '';
  const fromRoot = (name: string, sources: readonly (string | null)[]) =>
    sources.map((source) =>
      source === null
        ? ''
        : slashPath(
            relative(
              options.repoRoot,
              resolve(dirname(join(outDir, name)), source)
            )
          )
    );
  const readChunks: Plugin = {
    name: 'crash-maps-read',
    apply: 'build',
    config: {
      order: 'post',
      handler: () => ({ build: { sourcemap: 'hidden' } }),
    },
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    generateBundle: {
      order: 'pre',
      handler(_options, bundle) {
        for (const [name, output] of Object.entries(bundle)) {
          if (output.type !== 'chunk' || !output.map) continue;
          kept.set(name, {
            lines: countLines(output.code),
            mappings: output.map.mappings,
            modules: moduleSizes(options.repoRoot, output.modules),
            sources: fromRoot(name, output.map.sources),
          });
        }
      },
    },
  };
  const write: Plugin = {
    name: 'crash-maps-write',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        for (const [file, output] of Object.entries(bundle)) {
          if (!file.endsWith('.js.map')) continue;
          const name = file.slice(0, -'.map'.length);
          if (output.type === 'asset' && !kept.has(name)) {
            const { mappings, sources } = workerMap(output.source);
            kept.set(name, {
              lines: 0,
              mappings,
              sources: fromRoot(name, sources),
            });
          }
          delete bundle[file];
        }
      },
    },
    writeBundle: {
      order: 'post',
      handler(_options, bundle) {
        removeTree(mapsDir);
        mkdirSync(mapsDir, { recursive: true });
        for (const [name, map] of kept) {
          const output = bundle[name];
          // Later plugins only put whole lines in front of a finished chunk.
          const added =
            output?.type === 'chunk' ? countLines(output.code) - map.lines : 0;
          writeFileSync(
            join(mapsDir, `${basename(name)}.json`),
            JSON.stringify({
              sources: map.sources,
              modules: map.modules,
              mappings: ';'.repeat(added) + map.mappings,
            })
          );
        }
      },
    },
  };
  return [readChunks, write];
}
