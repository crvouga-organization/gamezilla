import { resolve } from 'node:path';
import { defineConfig } from '@lingui/cli';
import { babelExtractor } from '@lingui/cli/api/extractors/babel';
import { formatter } from '@lingui/format-po';

import { createFastLinguiExtractor } from '../platform/build/workspace-cli-harness/catalog/fast-lingui-extractor';
import {
  LINGUI_CATALOG_SOURCES,
  LINGUI_SOLID_MACRO,
} from '../platform/build/workspace-cli-harness/catalog/lingui-scope';

const LINGUI_CATALOG_INCLUDE = LINGUI_CATALOG_SOURCES.map(
  (dir) => `<rootDir>/${dir}`
);

const RUNTIME = '@platform/lingui-solid-client/runtime';

const fastBabelExtractor =
  'extract' in babelExtractor
    ? createFastLinguiExtractor(babelExtractor)
    : babelExtractor;

export default defineConfig({
  rootDir: resolve(import.meta.dirname, '..').replaceAll('\\', '/'),
  sourceLocale: 'en',
  locales: ['en'],
  compileNamespace: 'ts',
  format: formatter({ origins: true, lineNumbers: false }),
  extractors: [fastBabelExtractor],
  macro: {
    jsxPackage: [LINGUI_SOLID_MACRO],
    jsxRuntime: 'solid',
  },
  runtimeConfigModule: {
    Trans: [RUNTIME, 'Trans'],
    useLingui: [RUNTIME, 'useLingui'],
  },
  catalogs: [
    {
      path: '<rootDir>/product/app-shell/app-root-shared/locales/{locale}/messages',
      include: [...LINGUI_CATALOG_INCLUDE],
      exclude: [
        '**/node_modules/**',
        '**/dist/**',
        '**/tests/**',
        '**/*.test.{ts,tsx}',
      ],
    },
  ],
});
