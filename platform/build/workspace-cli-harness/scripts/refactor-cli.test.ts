import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { options } from './agent-output';
import { fix } from './refactor-cli';

function setupDemoPackage(root: string): string {
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ workspaces: ['libs/*'] })
  );
  const pkgDir = join(root, 'libs/demo-shared-ts');
  mkdirSync(join(pkgDir, 'src'), { recursive: true });
  writeFileSync(
    join(pkgDir, 'package.json'),
    JSON.stringify({
      name: '@libs/demo-shared-ts',
      scripts: { tc: 'tsc --noEmit -p ./tsconfig.tc.json' },
    })
  );
  writeFileSync(
    join(pkgDir, 'tsconfig.tc.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        noEmit: true,
        noLib: true,
        types: [],
        module: 'ESNext',
        target: 'ESNext',
        moduleResolution: 'bundler',
      },
      include: ['src/**/*.ts'],
    })
  );
  const samplePath = join(pkgDir, 'src/sample.ts');
  writeFileSync(
    samplePath,
    'export interface Box { readonly value: number }\n'
  );
  return samplePath;
}

test('fix supports check dry-run and write mode with idempotent strict-ts fixes', () => {
  const cache = join(import.meta.dir, '../../../.cache');
  mkdirSync(cache, { recursive: true });
  const root = mkdtempSync(join(cache, 'refactor-cli-'));
  const cwd = process.cwd();
  try {
    const samplePath = setupDemoPackage(root);
    process.chdir(root);
    const args = ['fix', '--path', 'libs/demo-shared-ts', '--strict-ts'];
    const dry = fix(options([...args, '--check']));
    expect(dry.code).toBe(0);
    expect(dry.rows.join('\n')).toContain('files=1');
    expect(readFileSync(samplePath, 'utf8')).toContain('export interface Box');
    const applied = fix(options([...args, '--write']));
    expect(applied.code).toBe(0);
    expect(readFileSync(samplePath, 'utf8')).toContain(
      'export type Box = { readonly value: number };'
    );
    const second = fix(options([...args, '--check']));
    expect(second.rows.join('\n')).toContain('files=0');
  } finally {
    process.chdir(cwd);
    removeTree(root, { whenLocked: 'leave' });
  }
});
