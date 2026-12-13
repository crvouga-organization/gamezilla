import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { startupShellIssues } from '@pkgs/ui-root-shared-ts/testing';
import { openingDocument } from '@pkgs/vite-workspace-resolver-server-ts/design-system-plugins';

const opening = openingDocument(join(import.meta.dir, '../../..'), 'site');

test('the opening document paints navigation in the product palette', async () => {
  const html = await Bun.file(join(import.meta.dir, '..', 'index.html')).text();
  expect(startupShellIssues(opening.render(html), 'product')).toEqual([]);
});
