import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import { options } from './agent-output';
import { solidTargets } from './lint-package-runners';
import { fix } from './refactor-cli';

function setupDemoPackage(root: string): string {
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ workspaces: ['product/*/*'] })
  );
  const pkgDir = join(root, 'product/play/demo-shared');
  mkdirSync(join(pkgDir, 'src'), { recursive: true });
  writeFileSync(
    join(pkgDir, 'package.json'),
    JSON.stringify({
      name: '@product/demo-shared',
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
  const cache = join(findWorkspaceRoot(import.meta.dir), '.cache');
  mkdirSync(cache, { recursive: true });
  const root = mkdtempSync(join(cache, 'refactor-cli-'));
  const cwd = process.cwd();
  try {
    const samplePath = setupDemoPackage(root);
    process.chdir(root);
    const args = ['fix', '--path', 'product/play/demo-shared', '--strict-ts'];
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

test('the Bun lint pass fixes in place without replacing a workspace jsconfig', () => {
  const root = mkdtempSync(join(tmpdir(), 'refactor-cli-'));
  const cwd = process.cwd();
  try {
    const file = setupDemoPackage(root);
    const pkg = 'product/play/demo-shared';
    const local = join(root, pkg, 'jsconfig.json');
    const sample = 'export let answer = 42;\n';
    writeFileSync(file, sample);
    writeFileSync(local, '{"include":["keep.js"]}');
    writeFileSync(
      join(root, 'oxlint.config.mts'),
      "export default {rules:{'eslint/prefer-const':'error'}};"
    );
    process.chdir(root);
    const run = (pass: string, mode: string) =>
      fix(options(['fix', '--path', pkg, pass, mode])).rows[0];
    expect(run('--lint', '--check')).toContain('nonzero=1');
    expect(readFileSync(file, 'utf8')).toBe(sample);
    expect(run('--oxlint', '--write')).toContain('nonzero=0');
    expect(readFileSync(file, 'utf8')).toContain('export const answer');
    expect(readFileSync(local, 'utf8')).toBe('{"include":["keep.js"]}');
    expect(run('--lint', '--check')).toContain('nonzero=0');
  } finally {
    process.chdir(cwd);
    removeTree(root, { whenLocked: 'leave' });
  }
});

test('lint covers an entire named workspace, including tests and examples', () => {
  const dir = 'product/play/game-companion-client';
  expect(solidTargets(dir)).toContain(dir);
  expect(solidTargets('product/play/game-companion')).toEqual([]);
});
