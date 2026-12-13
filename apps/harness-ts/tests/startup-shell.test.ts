import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { startupShellIssues } from '@pkgs/ui-root-shared-ts/testing';
import { openingDocument } from '@pkgs/vite-workspace-resolver-server-ts/design-system-plugins';

const opening = openingDocument(join(import.meta.dir, '../../..'), 'harness');

test('the boot screen paints design tokens and the activity indicator', async () => {
  const html = await Bun.file(join(import.meta.dir, '..', 'index.html')).text();
  expect(startupShellIssues(opening.render(html), 'harness')).toEqual([]);
});
