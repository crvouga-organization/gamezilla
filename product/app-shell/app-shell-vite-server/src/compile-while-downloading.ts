import type { Plugin } from 'vite';

export const COMPILE_WHILE_DOWNLOADING = '//# allFunctionsCalledOnLoad';

export function compileWhileDownloading(): Plugin {
  return {
    name: 'compile-while-downloading',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        for (const output of Object.values(bundle))
          if (output.type === 'chunk')
            output.code = `${COMPILE_WHILE_DOWNLOADING}\n${output.code}`;
      },
    },
  };
}
