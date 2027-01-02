import { afterEach, beforeEach, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { SourceMap } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { crashMaps } from '@product/app-shell-vite-server/crash-maps';
import { build, type Plugin } from 'vite';

const MAIN = `const label: string | null = Math.random() > 2 ? 'a' : null;
new Worker(new URL('./background.ts', import.meta.url), { type: 'module' });

throw new Error(\`main broke \${label}\`);
`;
const WORKER = `type Message = string;

throw new Error('worker broke' as Message);
`;

/** Stands for the release plugins that put lines in front of finished code. */
const notice: Plugin = {
  name: 'late-notice',
  enforce: 'post',
  generateBundle: {
    order: 'post',
    handler(_options, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type === 'chunk')
          output.code = `// first\n// second\n${output.code}`;
      }
    },
  },
};

let root = '';
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'crash-maps-test-')));
  mkdirSync(join(root, 'app/src'), { recursive: true });
  writeFileSync(
    join(root, 'app/index.html'),
    '<!doctype html><script type="module" src="/src/main.ts"></script>'
  );
  writeFileSync(join(root, 'app/src/main.ts'), MAIN);
  writeFileSync(join(root, 'app/src/background.ts'), WORKER);
});
afterEach(() => removeTree(root));

async function release(mapsDir: string | undefined): Promise<string[]> {
  await build({
    root: join(root, 'app'),
    configFile: false,
    logLevel: 'silent',
    plugins: [...crashMaps({ mapsDir, repoRoot: root }), notice],
  });
  return readdirSync(join(root, 'app/dist'), {
    recursive: true,
    encoding: 'utf8',
  });
}

function textsField(value: object, key: string): string[] {
  const field: unknown = Reflect.get(value, key);
  return Array.isArray(field) ? field.map(String) : [];
}

/** Where a piece of the shipped code came from, by the map kept for it. */
function origin(mapsDir: string, chunk: string, text: string) {
  const code = readFileSync(join(root, 'app/dist', chunk), 'utf8').split('\n');
  const line = code.findIndex((row) => row.includes(text));
  const name = chunk.split('/').at(-1) ?? chunk;
  const kept: unknown = JSON.parse(
    readFileSync(join(mapsDir, `${name}.json`), 'utf8')
  );
  if (typeof kept !== 'object' || kept === null) throw new Error('No map');
  const entry = new SourceMap({
    file: name,
    version: 3,
    sources: textsField(kept, 'sources'),
    sourcesContent: [],
    names: [],
    mappings: String(Reflect.get(kept, 'mappings')),
    sourceRoot: '',
  }).findEntry(line, code[line]?.indexOf(text) ?? -1);
  return 'originalSource' in entry
    ? `${entry.originalSource}:${String(entry.originalLine + 1)}`
    : undefined;
}

const chunkNamed = (files: readonly string[], name: string): string => {
  const found = files.find((file) => file.includes(name) && /\.js$/.test(file));
  if (found === undefined) throw new Error(`No ${name} chunk`);
  return found;
};

test('a release keeps its maps apart and ships none of them', async () => {
  const mapsDir = join(root, 'maps');
  const files = await release(mapsDir);
  expect(files.filter((file) => file.endsWith('.map'))).toEqual([]);
  for (const file of files.filter((name) => name.endsWith('.js')))
    expect(readFileSync(join(root, 'app/dist', file), 'utf8')).not.toContain(
      'sourceMappingURL'
    );
  expect(origin(mapsDir, chunkNamed(files, 'index'), 'main broke')).toBe(
    'app/src/main.ts:4'
  );
  expect(origin(mapsDir, chunkNamed(files, 'background'), 'worker broke')).toBe(
    'app/src/background.ts:3'
  );
});

test('a kept map says how much code each source file added', async () => {
  const mapsDir = join(root, 'maps');
  const name = chunkNamed(await release(mapsDir), 'index')
    .split('/')
    .at(-1);
  const kept: unknown = JSON.parse(
    readFileSync(join(mapsDir, `${name}.json`), 'utf8')
  );
  expect(kept).toHaveProperty(
    ['modules', 'app/src/main.ts'],
    expect.any(Number)
  );
});

test('a build that is not a release makes no maps', async () => {
  expect(crashMaps({ mapsDir: undefined, repoRoot: root })).toEqual([]);
  expect(crashMaps({ mapsDir: ' ', repoRoot: root })).toEqual([]);
  const files = await release(undefined);
  expect(files.filter((file) => file.endsWith('.map'))).toEqual([]);
  expect(existsSync(join(root, 'maps'))).toBe(false);
});
