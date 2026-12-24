import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  isString,
  objectOf,
  parseChecked,
  recordOf,
} from '@platform/workspace-cli-harness/checked-shape';

// regression: app-env-identity-context-dependency-missing
test('the extracted identity context declares its Solid context dependency', () => {
  const root = join(import.meta.dirname, '../../../..');
  const manifest = parseChecked(
    objectOf({ dependencies: recordOf(isString) }),
    readFileSync(
      join(root, 'product/app-shell/app-env-client/package.json'),
      'utf8'
    ),
    'app-env-client-ts package.json'
  );
  const identity = readFileSync(
    join(
      root,
      'product/app-shell/app-env-client/src/global-menu-identity-context.tsx'
    ),
    'utf8'
  );
  expect(identity).toContain('@platform/solid-context-client/define-context');
  expect(manifest.dependencies['@platform/solid-context-client']).toBe(
    'workspace:*'
  );
});
