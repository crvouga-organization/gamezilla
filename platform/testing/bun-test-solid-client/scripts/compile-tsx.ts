import { join } from 'node:path';
import { transformSync } from '@babel/core';
import { createTransformCache } from './transform-cache';
import { WORKSPACE_ROOT } from './workspace-root';

const configFile = require.resolve('../src/babel.config.cjs');

const LINGUI_ACTIVATE =
  'import { i18n as __gzLingui } from "@lingui/core"; ' +
  'if (__gzLingui.locale == null || __gzLingui.locale === "") { ' +
  '__gzLingui.loadAndActivate({ locale: "en", messages: {} }); } ';

const TRANSFORM_MANIFESTS = [
  require.resolve('@babel/core/package.json'),
  require.resolve('@babel/preset-typescript/package.json'),
  require.resolve(
    '@babel/plugin-transform-explicit-resource-management/package.json'
  ),
  require.resolve('@lingui/babel-plugin-lingui-macro/package.json'),
  require.resolve('@solidjs/babel-plugin/package.json'),
] as const;

export function tsxCompiler(
  settings: string
): (path: string, source: string) => string {
  return createTransformCache(transformSolidTsx, settings, [
    configFile,
    import.meta.filename,
    join(WORKSPACE_ROOT, 'lingui.config.ts'),
    ...TRANSFORM_MANIFESTS,
  ]);
}

function transformSolidTsx(path: string, source: string): string {
  const result = transformSync(source, {
    filename: path,
    babelrc: false,
    configFile,
    sourceMaps: 'inline',
    parserOpts: {
      plugins: ['typescript', 'jsx', 'explicitResourceManagement'],
    },
  });
  const code = result?.code ?? source;
  return code.includes('@lingui/core') ? `${LINGUI_ACTIVATE}${code}` : code;
}
