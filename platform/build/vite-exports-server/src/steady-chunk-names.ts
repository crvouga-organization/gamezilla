import type { Plugin } from 'vite';

const CHUNK_NAMES_FILE = 'importmap.json';
const CHUNK_NAMES_TAG = '<script type="importmap">';
const ASKS_FOR_A_FILE = /type="module"|modulepreload/;

function requireNamesBeforeFiles(page: string): void {
  const names = page.indexOf(CHUNK_NAMES_TAG);
  if (names < 0) throw new Error('The page does not say where its files are');
  if (page.search(ASKS_FOR_A_FILE) < names)
    throw new Error('The page asks for a file before it says where files are');
}

export function steadyChunkNames(): Plugin {
  return {
    name: 'steady-chunk-names',
    apply: 'build',
    enforce: 'post',
    config: () => ({ build: { chunkImportMap: true } }),
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const page = bundle['index.html'];
        if (page?.type !== 'asset') return;
        if (bundle[CHUNK_NAMES_FILE] === undefined)
          throw new Error('Missing the chunk names of the page');
        requireNamesBeforeFiles(String(page.source));
        delete bundle[CHUNK_NAMES_FILE];
      },
    },
  };
}
