import { createInstrumenter } from 'istanbul-lib-instrument';

export function criticalInstrumenter() {
  return createInstrumenter({
    esModules: true,
    parserPlugins: ['typescript', 'jsx', 'importAttributes'],
    compact: false,
    generatorOpts: {
      retainLines: true,
      shouldPrintComment: (text: string) => text.trim() !== '@ts-ignore',
    },
  });
}
