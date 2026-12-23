import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { nonDocsErrors } from './verify-pr-preflight';

const SCREENS = 'libs/spaces-client-ts/src';
const MACRO = "import { t } from '@lingui/core/macro';\n";
const JSX_MACRO =
  "import {\n  Trans,\n} from '@pkgs/lingui-solid-client-ts/macro';\n";

const made = { root: '' };
beforeEach(() => {
  made.root = mkdtempSync(join(tmpdir(), 'lingui-macro-files-'));
});
afterEach(() => removeTree(made.root));

function preflightFor(files: Readonly<Record<string, string>>) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(made.root, path)), { recursive: true });
    writeFileSync(join(made.root, path), text);
  }
  return nonDocsErrors(
    [...Object.keys(files), `${SCREENS}/deleted-on-main.ts`],
    undefined,
    async () => [],
    made.root
  );
}

test('a pull request cannot add a translation macro to a file that never compiles it', async () => {
  const errors = await preflightFor({
    [`${SCREENS}/hand-over-text.ts`]: MACRO,
    [`${SCREENS}/seat-text.ts`]: JSX_MACRO,
  });
  expect(errors.map((error) => error.split(':')[0])).toEqual([
    `${SCREENS}/hand-over-text.ts`,
    `${SCREENS}/seat-text.ts`,
  ]);
  expect(errors[0]).toContain('Rename it to .tsx.');
});

test('compiled, type-only and untranslated files pass', async () => {
  expect(
    await preflightFor({
      [`${SCREENS}/hand-over-text.tsx`]: MACRO,
      [`${SCREENS}/augmentation.ts`]:
        "import type {} from '@lingui/core/macro';\n",
      [`${SCREENS}/plain.ts`]: 'export {};\n',
      'apps/product-api-ts/src/elsewhere.ts': MACRO,
    })
  ).toEqual([]);
});
