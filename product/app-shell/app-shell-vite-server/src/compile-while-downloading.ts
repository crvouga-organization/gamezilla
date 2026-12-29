import type { Plugin, Rolldown } from 'vite';
import { findEntryChunk } from './preload-dynamic-entry.ts';
import { chunksAtStart } from './stage-dynamic-entry.ts';

export const COMPILE_WHILE_DOWNLOADING = '//# allFunctionsCalledOnLoad';

function requireStart(
  bundle: Rolldown.OutputBundle,
  entries: readonly string[]
): void {
  const startsFromPage = Object.values(bundle).some(
    (output) =>
      output.type === 'chunk' &&
      output.isEntry &&
      output.facadeModuleId?.endsWith('.html')
  );
  if (!startsFromPage) return;
  for (const entry of entries)
    if (findEntryChunk(bundle, entry) === undefined)
      throw new Error(`The start no longer loads ${entry}`);
}

export function compileWhileDownloading(entries: readonly string[]): Plugin {
  return {
    name: 'compile-while-downloading',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        requireStart(bundle, entries);
        for (const name of chunksAtStart(bundle, entries)) {
          const output = bundle[name];
          if (output?.type !== 'chunk') continue;
          output.code = `${COMPILE_WHILE_DOWNLOADING}\n${output.code}`;
        }
      },
    },
  };
}
