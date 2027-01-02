import { describe, expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { slashPath } from '@platform/os-shared/slash-path';

const sourceRoots = [
  '../../../../platform/ui/ui-client/src/',
  '../../../play/game-ui-client/src/',
  '../../../play/game-board-ui-client/src/',
  '../../../spaces/space-ui-client/src/',
  '../../../spaces/space-setup-client/src/',
].map((path) => new URL(path, import.meta.url));
const fixtures = sourceRoots
  .flatMap((root) =>
    readdirSync(root, { recursive: true })
      .map((file) => slashPath(String(file)))
      .filter((name) => name.endsWith('.example.tsx'))
      .map((name) => ({ root, name }))
  )
  .sort((a, b) => a.name.localeCompare(b.name));

import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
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
