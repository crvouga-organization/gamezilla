import { expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { zodWithoutJsonSchemas } from '@product/app-shell-vite-server/zod-without-json-schemas';
import { build, type Plugin } from 'vite';

const ENTRY = `import { z } from 'zod';
export const player = z.object({
  name: z.string().min(2),
  rating: z.number().int().optional(),
});`;

const entry: Plugin = {
  name: 'virtual-entry',
  resolveId: (id) => (id === 'virtual:entry' ? '\0virtual:entry' : null),
  load: (id) => (id === '\0virtual:entry' ? ENTRY : null),
};

async function builtModule(plugins: readonly Plugin[]): Promise<string> {
  const result = await build({
    root: resolve(import.meta.dir, '..'),
    configFile: false,
    logLevel: 'silent',
    publicDir: false,
    plugins: [entry, ...plugins],
    build: {
      write: false,
      minify: false,
      rolldownOptions: {
        input: 'virtual:entry',
        preserveEntrySignatures: 'strict',
      },
    },
  });
  const [bundle] = [result].flat();
  if (bundle === undefined || !('output' in bundle))
    throw new Error('Expected a finished build');
  return bundle.output[0].code;
}

test('the browser build checks values without the code that describes them as JSON', async () => {
  const whole = await builtModule([]);
  const code = await builtModule([zodWithoutJsonSchemas()]);

  expect(whole).toContain('json-schema.org');
  expect(code).not.toContain('json-schema.org');
  expect(whole.length - code.length).toBeGreaterThan(25_000);

  const folder = mkdtempSync(join(tmpdir(), 'zod-without-json-schemas-'));
  try {
    const file = join(folder, 'player.mjs');
    writeFileSync(file, code);
    const { player } = await import(file);

    expect(player.safeParse({ name: 'Ada', rating: 1200 }).success).toBe(true);
    expect(player.safeParse({ name: 'A' }).success).toBe(false);
    expect(player['~standard'].validate({ name: 'Ada' })).toEqual({
      value: { name: 'Ada' },
    });
    expect(player.shape.name.minLength).toBe(2);
    expect(() => player.toJSONSchema()).toThrow(
      'The browser build makes no JSON schemas'
    );
  } finally {
    removeTree(folder, { whenLocked: 'leave' });
  }
});
