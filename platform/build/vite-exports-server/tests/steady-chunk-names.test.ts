import { expect, test } from 'bun:test';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { steadyChunkNames } from '@platform/vite-exports-server/steady-chunk-names';
import { build, type Plugin } from 'vite';

const SOURCES: Readonly<Record<string, string>> = {
  'index.html':
    '<!doctype html><script type="module" src="./entry.js"></script>',
  'entry.js': `import { shared } from './shared.js';
globalThis.shown = shared;
globalThis.open = () => import('./game.js');`,
  'shared.js': 'export const shared = globalThis.now();',
  'game.js': `import { rules } from './rules.js';
import { shared } from './shared.js';
export const game = [shared, rules];`,
};

async function withProject<T>(work: (root: string) => Promise<T>): Promise<T> {
  const root = mkdtempSync(join(tmpdir(), 'steady-chunk-names-'));
  try {
    for (const [name, source] of Object.entries(SOURCES))
      writeFileSync(join(root, name), source);
    return await work(root);
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
}

async function release(
  root: string,
  plugins: readonly Plugin[],
  rules = 'first'
): Promise<readonly string[]> {
  writeFileSync(
    join(root, 'rules.js'),
    `export const rules = globalThis.now(${JSON.stringify(rules)});`
  );
  await build({
    root,
    configFile: false,
    logLevel: 'silent',
    publicDir: false,
    plugins: [...plugins],
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: ['shared', 'rules'].map((name) => ({
              name,
              test: (id: string) => id.endsWith(`/${name}.js`),
            })),
          },
        },
      },
    },
  });
  return readdirSync(join(root, 'dist/assets')).sort();
}

function renamedByAChange(
  plugins: readonly Plugin[]
): Promise<readonly string[]> {
  return withProject(async (root) => {
    const before = await release(root, plugins);
    const after = await release(root, plugins, 'changed');
    return after
      .filter((name) => !before.includes(name))
      .map((name) => name.replace(/-[\w-]{8}\.js$/, ''));
  });
}

// regression: release-renames-every-file-that-loads-a-changed-one
test('a changed file takes a new name while the files that load it keep theirs', async () => {
  expect(await renamedByAChange([steadyChunkNames()])).toEqual(['rules']);
  expect(await renamedByAChange([])).toEqual(['game', 'index', 'rules']);
});

test('the page says where each file is, before it loads the first one', async () => {
  await withProject(async (root) => {
    const files = await release(root, [steadyChunkNames()]);
    const page = readFileSync(join(root, 'dist/index.html'), 'utf8');
    const source = /<script type="importmap">([^<]*)<\/script>/.exec(page)?.[1];
    const map = JSON.parse(source ?? '{}');
    if (
      typeof map !== 'object' ||
      map === null ||
      !('imports' in map) ||
      map.imports === null ||
      typeof map.imports !== 'object' ||
      Array.isArray(map.imports)
    )
      throw new Error('Expected an import map');
    const imports: readonly unknown[] = Object.values(map.imports);

    expect(
      imports
        .map((path) => {
          if (typeof path !== 'string')
            throw new Error('Expected a module path');
          return path.replace('/assets/', '');
        })
        .sort()
    ).toEqual([...files]);
    expect(page.indexOf('importmap')).toBeLessThan(
      page.indexOf('src="/assets/')
    );
    expect(existsSync(join(root, 'dist/importmap.json'))).toBe(false);
  });
});

// regression: returning-visitor-asked-for-files-by-names-that-do-not-exist
test('a page that asks for a file before it says where files are is not built', async () => {
  const asksAtTheTop: Plugin = {
    name: 'asks-at-the-top',
    transformIndexHtml: () => [
      {
        tag: 'script',
        children:
          'var l=document.createElement("link");l.rel="modulepreload";l.href="/assets/entry.js";document.head.appendChild(l);',
        injectTo: 'head-prepend',
      },
    ],
  };
  await withProject(async (root) => {
    await expect(
      release(root, [steadyChunkNames(), asksAtTheTop])
    ).rejects.toThrow('asks for a file before it says where files are');
  });
});
