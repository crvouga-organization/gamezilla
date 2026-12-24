import { expect, test } from 'bun:test';
import { join } from 'node:path';

test('horizontal feedback draft strips disable vertical scrolling', async () => {
  const css = await Bun.file(
    join(import.meta.dir, '..', 'src/evidence-studio.module.css')
  ).text();
  for (const selector of ['.categoryBar', '.gallery', '.mediaActions']) {
    const pattern = new RegExp(`\\${selector}\\s*\\{([^}]*)\\}`);
    const body = pattern.exec(css)?.[1];
    expect(body, selector).toMatch(/overflow-x:\s*auto;/);
    expect(body, selector).toMatch(/overflow-y:\s*hidden;/);
  }
});
