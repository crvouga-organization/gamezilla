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

export function skipLoadedPreloads(): Plugin {
  let bundle: ImportGraph = {};
  const loadedByHost = new Map<string, Set<string>>();
  return {
    name: 'skip-loaded-preloads',
    apply: 'build',
    config: () => ({
      build: {
        modulePreload: {
          resolveDependencies: (
            _target,
            dependencies,
            { hostId, hostType }
          ) => {
            if (hostType === 'html') return dependencies;
            const loaded =
              loadedByHost.get(hostId) ?? loadedWith(bundle, hostId);
            loadedByHost.set(hostId, loaded);
            return dependencies.filter((name) => !loaded.has(name));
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
