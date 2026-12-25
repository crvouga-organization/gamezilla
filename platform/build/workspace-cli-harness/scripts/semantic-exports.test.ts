import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { DESIGN_SYSTEM_PACKAGES } from './design-vocabulary';
import { listFiles, REPO_ROOT } from './lint-package-inputs';

function keys(p: unknown) {
  return typeof p === 'object' && p !== null ? Object.keys(p) : [];
}

function openContracts(manifest: unknown) {
  if (typeof manifest !== 'object' || !manifest || !('exports' in manifest))
    return ['missing exports'];
  return keys(manifest.exports).filter(
    (key) => key === '.' || key.includes('*')
  );
}

test('renderer packages publish explicit subpaths only', () => {
  for (const pkg of DESIGN_SYSTEM_PACKAGES) {
    if (pkg.endsWith('-swift')) continue;
    const manifest: unknown = JSON.parse(
      readFileSync(join(REPO_ROOT, pkg, 'package.json'), 'utf8')
    );
    expect(openContracts(manifest), pkg).toEqual([]);
  }
});

test.each(['.', './*', './src/*', './*.css', './fixtures/*'])(
  'rejects broad export %s',
  (key) => {
    expect(openContracts({ exports: { [key]: './src/*.tsx' } })).toEqual([key]);
  }
);

function rendererAlias(text: string) {
  return Array.from(DESIGN_SYSTEM_PACKAGES).some((pkg) =>
    text.includes(pkg + '/')
  );
}

function aliases(path: string) {
  const text = readFileSync(join(REPO_ROOT, path), 'utf8');
  if (!text.includes('"paths"')) return [];
  const config: unknown = ts.parseConfigFileTextToJson(path, text).config;
  if (!config || typeof config !== 'object' || !('compilerOptions' in config))
    return [];
  const options = config.compilerOptions;
  if (!options || typeof options !== 'object' || !('paths' in options))
    return [];
  const paths = options.paths;
  if (!paths || typeof paths !== 'object') return [];
  return Object.entries(paths).filter(
    ([key, value]) => rendererAlias(key) || rendererAlias(JSON.stringify(value))
  );
}

test('TypeScript resolution respects renderer package exports', () => {
  const files = listFiles(['--', '*tsconfig*.json']);
  if (!files)
    throw new Error('Cannot enumerate workspace TypeScript configurations');
  expect(files.length).toBeGreaterThan(0);
  for (const path of files) expect(aliases(path), path).toEqual([]);
});
