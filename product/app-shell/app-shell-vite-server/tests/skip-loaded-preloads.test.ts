import { expect, test } from 'bun:test';
import {
  loadedWith,
  skipLoadedPreloads,
} from '@product/app-shell-vite-server/skip-loaded-preloads';
import { build, type Plugin } from 'vite';

const SOURCES: Readonly<Record<string, string>> = {
  'virtual:entry': `import { shared } from 'virtual:shared';
globalThis.shown = shared;
globalThis.open = () => import('virtual:game');`,
  'virtual:shared': 'export const shared = globalThis.now();',
  'virtual:rules': 'export const rules = globalThis.now();',
  'virtual:game': `import { shared } from 'virtual:shared';
import { rules } from 'virtual:rules';
export const game = [shared, rules];`,
};

const sources: Plugin = {
  name: 'virtual-sources',
  resolveId: (id) => (id in SOURCES ? `\0${id}` : null),
  load: (id) => SOURCES[id.slice(1)] ?? null,
};

async function preloadsOfTheEntry(
  plugins: readonly Plugin[]
): Promise<readonly string[]> {
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    plugins: [sources, ...plugins],
    build: {
      write: false,
      rolldownOptions: {
        input: 'virtual:entry',
        output: {
          chunkFileNames: '[name].js',
          codeSplitting: {
            groups: ['shared', 'rules'].map((name) => ({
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
  const entry = bundle.output.find(
    (output) => output.type === 'chunk' && output.isEntry
  );
  if (entry?.type !== 'chunk') throw new Error('Missing entry chunk');
  const listed = /m\.f=\[([^\]]*)\]/.exec(entry.code)?.[1] ?? '';
  return [...listed.matchAll(/"([^"]+)"/g)].map((match) => match[1] ?? '');
}

test('a dynamic import preloads only the scripts its caller has not loaded', async () => {
  expect(await preloadsOfTheEntry([])).toContain('shared.js');
  const listed = await preloadsOfTheEntry([skipLoadedPreloads()]);
  expect(listed).toContain('rules.js');
  expect(listed.some((name) => name.includes('game'))).toBe(true);
  expect(listed).not.toContain('shared.js');
});

test('the loaded set follows static imports through cycles and missing files', () => {
  const bundle = {
    'a.js': { type: 'chunk', imports: ['b.js', 'gone.js'] },
    'b.js': { type: 'chunk', imports: ['a.js'] },
    'c.js': { type: 'chunk', imports: ['a.js'] },
  } as const;
  expect([...loadedWith(bundle, 'a.js')].sort()).toEqual([
    'a.js',
    'b.js',
    'gone.js',
  ]);
});
