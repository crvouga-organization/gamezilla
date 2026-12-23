import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { startupShellIssues } from '@platform/ui-shared/testing';
import { openingDocument } from '@platform/vite-workspace-resolver-server/design-system-plugins';

const opening = openingDocument(join(import.meta.dir, '../../..'), 'harness');

test('the boot screen paints design tokens and the activity indicator', async () => {
  const html = await Bun.file(join(import.meta.dir, '..', 'index.html')).text();
  expect(startupShellIssues(opening.render(html), 'harness')).toEqual([]);
});
