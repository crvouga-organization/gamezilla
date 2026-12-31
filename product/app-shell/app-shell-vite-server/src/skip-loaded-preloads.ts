import { walkDepthFirst } from '@platform/vite-exports-server/depth-first';
import type { Plugin } from 'vite';

type ImportGraph = Readonly<
  Record<
    string,
    { readonly type: 'asset' | 'chunk'; readonly imports?: readonly string[] }
  >
>;

export function loadedWith(bundle: ImportGraph, host: string): Set<string> {
  const loaded = new Set<string>();
  walkDepthFirst([host], (name) => {
    if (loaded.has(name)) return [];
    loaded.add(name);
    return [...(bundle[name]?.imports ?? [])];
  });
  return loaded;
}

function neededFirst(
  bundle: ImportGraph,
  scripts: readonly string[]
): string[] {
  const waiting = new Set(scripts);
  const isReady = (name: string): boolean =>
    !bundle[name]?.imports?.some((needed) => waiting.has(needed));
  return scripts.map((first) => {
    const next = [...waiting].find(isReady) ?? [...waiting][0] ?? first;
    waiting.delete(next);
    return next;
  });
}

export function scriptsNeededFirst(
  bundle: ImportGraph,
  files: readonly string[]
): string[] {
  const isScript = (name: string): boolean => bundle[name]?.type === 'chunk';
  const scripts = neededFirst(bundle, files.filter(isScript)).values();
  return files.map((name) =>
    isScript(name) ? (scripts.next().value ?? name) : name
  );
}

export function skipLoadedPreloads(): Plugin {
  let bundle: ImportGraph = {};
  const loadedByHost = new Map<string, Set<string>>();
  return {
    name: 'skip-loaded-preloads',
    apply: 'build',
    config: () => ({
      build: {
        modulePreload: {
          resolveDependencies: (target, dependencies, { hostId, hostType }) => {
            if (hostType === 'html') return dependencies;
            if (/(^|\/)language-catalogue-/.test(target)) return [];
            const loaded =
              loadedByHost.get(hostId) ?? loadedWith(bundle, hostId);
            loadedByHost.set(hostId, loaded);
            return scriptsNeededFirst(
              bundle,
              (dependencies.length > 0 ? dependencies : [target]).filter(
                (name) => bundle[name] !== undefined && !loaded.has(name)
              )
            );
          },
        },
      },
    }),
    generateBundle: {
      order: 'pre',
      handler(_, output) {
        bundle = output;
        loadedByHost.clear();
      },
    },
  };
}
