import { expect, test } from 'bun:test';
import { join } from 'node:path';

test('hitTarget uses layout containment so oversized hit areas stay ink overflow', async () => {
  const css = await Bun.file(
    join(import.meta.dir, '..', 'src/hosts.css')
  ).text();
  const rule = /\.hitTarget \{([^}]*)\}/.exec(css);
  expect(rule?.[1]).toMatch(/contain:\s*layout;/);
});
