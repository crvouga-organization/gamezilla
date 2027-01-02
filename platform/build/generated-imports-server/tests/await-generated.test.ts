import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { awaitGenerated } from '@platform/generated-imports-server/await-generated';
import { build } from 'vite';

const made: string[] = [];

afterEach(() => {
  for (const directory of made.splice(0)) removeTree(directory);
});

function project() {
  const root = mkdtempSync(join(tmpdir(), 'await-generated-'));
  made.push(root);
  writeFileSync(
    join(root, 'main.js'),
    "import { words } from './words';\nimport { other } from './other';\nconsole.log(words, other);\n"
  );
  writeFileSync(join(root, 'other.js'), "export const other = 'other';\n");
  const outcome = join(root, 'outcome');
  const asked = Promise.withResolvers<void>();
  return {
    words: (text: string) =>
      writeFileSync(
        join(root, 'words.js'),
        `export const words = ${JSON.stringify(text)};\n`
      ),
    finish: (result: string) => {
      writeFileSync(`${outcome}.part`, result);
      renameSync(`${outcome}.part`, outcome);
    },
    build: async (outcomeFile: string | undefined, limitMs?: number) => {
      const result = await build({
        root,
        configFile: false,
        logLevel: 'silent',
        plugins: [
          {
            name: 'words-asked-for',
            enforce: 'pre',
            resolveId: {
              order: 'pre',
              filter: { id: /\/words$/ },
              handler: () => asked.resolve(),
            },
          },
          awaitGenerated(/\/words$/, outcomeFile, limitMs),
        ],
        build: {
          write: false,
          rollupOptions: { input: join(root, 'main.js') },
        },
      });
      return JSON.stringify(result);
    },
    outcome,
    asked: asked.promise,
  };
}

test('a build started before its generator finishes uses what the generator wrote', async () => {
  const world = project();
  const built = world.build(world.outcome);
  await world.asked;
  world.words('written late');
  world.finish('ok');
  expect(await built).toContain('written late');
});

test('a failed generator fails the build, even over a file from an earlier run', async () => {
  const world = project();
  world.words('from an earlier run');
  world.finish('failed');
  await expect(world.build(world.outcome)).rejects.toThrow('failed');
});

test('a generator that never ends cannot hold the build for ever', async () => {
  const world = project();
  world.words('from an earlier run');
  await expect(world.build(world.outcome, 100)).rejects.toThrow('in time');
});

test('a build without a generator beside it waits for nothing', async () => {
  const world = project();
  world.words('already there');
  expect(await world.build(undefined)).toContain('already there');
});
