import { build, type Plugin } from 'vite';

export type BuiltFile = {
  readonly fileName: string;
  readonly code: string;
  readonly isEntry: boolean;
};

export async function buildSources(
  sources: Readonly<Record<string, string>>,
  apart: readonly string[],
  plugins: readonly Plugin[],
  input = 'virtual:entry'
): Promise<readonly BuiltFile[]> {
  const virtual: Plugin = {
    name: 'virtual-sources',
    resolveId: (id) => (id in sources ? `\0${id}` : null),
    load: (id) => sources[id.slice(1)] ?? null,
  };
  const result = await build({
    base: './',
    configFile: false,
    logLevel: 'silent',
    plugins: [virtual, ...plugins],
    build: {
      write: false,
      minify: false,
      rolldownOptions: {
        input,
        output: {
          entryFileNames: '[name].js',
          chunkFileNames: '[name].js',
          codeSplitting: {
            groups: apart.map((name) => ({
              name,
              test: (id: string) => id.endsWith(`virtual:${name}`),
            })),
          },
        },
      },
    },
  });
  const [bundle] = [result].flat();
  if (bundle === undefined || !('output' in bundle))
    throw new Error('Expected a finished build');
  return bundle.output.flatMap((output) =>
    output.type === 'chunk'
      ? [
          {
            fileName: output.fileName,
            code: output.code,
            isEntry: output.isEntry,
          },
        ]
      : []
  );
}
