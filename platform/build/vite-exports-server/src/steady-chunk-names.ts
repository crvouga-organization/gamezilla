import type { Plugin } from 'vite';

const CHUNK_NAMES_FILE = 'importmap.json';

export function steadyChunkNames(): Plugin {
  return {
    name: 'steady-chunk-names',
    apply: 'build',
    enforce: 'post',
    config: () => ({ build: { chunkImportMap: true } }),
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        if (bundle['index.html'] === undefined) return;
        if (bundle[CHUNK_NAMES_FILE] === undefined)
          throw new Error('Missing the chunk names of the page');
        delete bundle[CHUNK_NAMES_FILE];
      },
    },
  };
}
