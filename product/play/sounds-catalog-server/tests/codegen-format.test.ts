import { expect, test } from 'bun:test';
import path from 'node:path';
import { validateCatalogYaml } from '../scripts/catalog-schema';
import { generateClientSource } from '../scripts/codegen';
import { parseLockfile } from '../scripts/lockfile';

const SHARED = path.resolve(
  import.meta.dir,
  '../../../../platform/sounds/sounds-shared'
);

async function generated(): Promise<string> {
  const catalog = validateCatalogYaml(
    await Bun.file(path.join(SHARED, 'sounds.yaml')).text()
  );
  const lockfile = parseLockfile(
    await Bun.file(path.join(SHARED, 'sounds.lock.json')).text()
  );
  if (!catalog.ok || lockfile === null) throw new Error('unreadable catalog');
  return generateClientSource(catalog.catalog, lockfile);
}

test('a sound spec too long for one line puts every element on its own line', async () => {
  const lines = (await generated()).split('\n');
  const opened = lines.flatMap((line, index) =>
    /^ {2}'[^']+': \[$/.test(line) ? [index] : []
  );
  expect(opened.length).toBeGreaterThan(0);
  for (const start of opened) {
    const end = lines.indexOf('  ],', start);
    const elements = lines.slice(start + 1, end);
    expect({
      spec: lines[start],
      elements: elements.filter((e) => e.includes(', ')),
    }).toEqual({
      spec: lines[start],
      elements: [],
    });
  }
});

test('the committed sound catalogue is exactly the generator output', async () => {
  const checkedIn = await Bun.file(
    path.join(SHARED, 'src/sounds.generated.ts')
  ).text();
  expect(checkedIn === (await generated())).toBe(true);
});
