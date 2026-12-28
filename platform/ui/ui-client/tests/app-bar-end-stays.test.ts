import { expect, test } from 'bun:test';
import { join } from 'node:path';

const sheet = join(
  import.meta.dir,
  '..',
  'src',
  'app-bar',
  'bar-surface.module.css'
);

// regression: app-bar-end-moves-with-breadcrumbs
test('the end of the app bar is as wide as what stands in it', async () => {
  const css = await Bun.file(sheet).text();
  const rule = css.match(/\n\.appBarEnd \{([^}]*)\}/)?.[1];
  expect(rule).toContain('grid-column: 3;');
  expect(rule).toContain('justify-self: end;');
});
