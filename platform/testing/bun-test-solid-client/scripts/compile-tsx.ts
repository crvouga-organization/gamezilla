// @io-wall-ok filesystem

import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { transformSync } from '@babel/core';
import { publishCacheFile } from '../src/cache-file';
import { WORKSPACE_ROOT } from './workspace-root';

const configFile = require.resolve('../src/babel.config.cjs');

const LINGUI_ACTIVATE =
  'import { i18n as __gzLingui } from "@lingui/core"; ' +
  'if (__gzLingui.locale == null || __gzLingui.locale === "") { ' +
  '__gzLingui.loadAndActivate({ locale: "en", messages: {} }); } ';

const CACHE_DIR = join(
  import.meta.dirname,
  '../node_modules/.cache/bun-test-solid'
);
const TRANSFORM_MANIFESTS = [
  require.resolve('@babel/core/package.json'),
  require.resolve('@babel/preset-typescript/package.json'),
  require.resolve(
    '@babel/plugin-transform-explicit-resource-management/package.json'
  ),
  require.resolve('@lingui/babel-plugin-lingui-macro/package.json'),
  require.resolve('@solidjs/babel-plugin/package.json'),
] as const;
const TRANSFORM_SALT = [
  readFileSync(configFile, 'utf8'),
  readFileSync(import.meta.filename, 'utf8'),
  readFileSync(join(WORKSPACE_ROOT, 'lingui.config.ts'), 'utf8'),
  ...TRANSFORM_MANIFESTS.map((path) => readFileSync(path, 'utf8')),
].join('\0');

export function tsxCompiler({
  settings,
  writer,
}: {
  readonly settings: readonly string[];
  readonly writer: string;
}): (path: string, source: string) => string {
  const salt = [TRANSFORM_SALT, ...settings].join('\0');
  return (path, source) => {
    const key = Bun.hash(`${salt}\0${path}\0${source}`).toString(36);
    const file = join(CACHE_DIR, `${key}.js`);
    try {
      return readFileSync(file, 'utf8');
    } catch {
      const code = transformSolidTsx(path, source);
      mkdirSync(CACHE_DIR, { recursive: true });
      publishCacheFile(
        { writeFileSync, renameSync, rmSync },
        file,
        `${file}.${writer}.tmp`,
        code
      );
      return code;
    }
  };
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
