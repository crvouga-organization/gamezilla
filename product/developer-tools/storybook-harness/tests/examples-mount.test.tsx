import { describe, expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { slashPath } from '@pkgs/os-shared-ts/slash-path';

const sourceRoots = [
  '../../ui-root-client-ts/src/',
  '../../game-ui-client-ts/src/',
  '../../game-board-ui-client-ts/src/',
  '../../space-ui-client-ts/src/',
].map((path) => new URL(path, import.meta.url));
const fixtures = sourceRoots
  .flatMap((root) =>
    readdirSync(root, { recursive: true })
      .map((file) => slashPath(String(file)))
      .filter((name) => name.endsWith('.example.tsx'))
      .map((name) => ({ root, name }))
  )
  .sort((a, b) => a.name.localeCompare(b.name));

import { SurfaceStackProvider } from '@pkgs/ui-root-client-ts/surface-stack';
import { loadExample } from './load-example';
import { renderUi } from './render';

describe('Storybook fixtures', () => {
  for (const { root, name: file } of fixtures) {
    test(`${file} mounts without throwing`, async () => {
      const Example = await loadExample(file, root);
      const { unmount } = renderUi(() => (
        <SurfaceStackProvider>
          <Example />
        </SurfaceStackProvider>
      ));
      expect(
        document.querySelector('[data-component="ExampleRoot"]'),
        file
      ).not.toBeNull();
      unmount();
    });
  }
});
