import { expect, test } from 'bun:test';
import { join } from 'node:path';

const src = join(import.meta.dir, '..', 'src');

test('top alerts sit bottom-left on short landscape viewports so side-rail status stays uncovered', async () => {
  const css = await Bun.file(
    join(src, 'toast-stack/toast-stack.module.css')
  ).text();
  expect(css).toMatch(
    /\.host\[data-placement="top"\][\s\S]*?@media \(max-height: 440px\)\s*\{\s*top: auto;\s*bottom: calc\(var\(--toast-safe-bottom\) \+ var\(--ui-space-2\)\);\s*left: var\(--ui-space-2\);/
  );
});

test('collection screens tighten vertical chrome in short landscape so tab panels stay usable', async () => {
  const css = await Bun.file(
    join(src, 'app-bar/bar-surface.module.css')
  ).text();
  expect(css).toMatch(
    /@media \(orientation: landscape\) and \(max-height: 30rem\)[\s\S]*?\[data-component="CollectionScreen"\] \[data-component="ScreenBody"\]\s*\{\s*padding-block: var\(--ui-space-xs\);/
  );
});
