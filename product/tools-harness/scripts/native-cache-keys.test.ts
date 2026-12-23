import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { removeTree } from '@platform/fs-server/remove-tree';
import { jsonArrayField, jsonField, requiredString } from './json-fields';

const ROOT = join(import.meta.dirname, '../../..');
const UI = 'platform/ui-semantic-client-swift';
const LIB = 'platform/clock-shared-swift';
const APP = 'apps/product-client-swift';

function writeFixtureFile(root: string, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

function writeRootFiles(root: string): void {
  const write = (path: string, text: string) =>
    writeFixtureFile(root, path, text);
  write('.gitignore', 'node_modules/\n.turbo/\n');
  write(
    'package.json',
    JSON.stringify({
      name: 'fixture',
      private: true,
      packageManager: `bun@${Bun.version}`,
      workspaces: ['apps/*', 'product/*', 'platform/*'],
      scripts: { 'task:tokens:generate': 'bun tokens.ts' },
    })
  );
  write(
    'product/tools-harness/package.json',
    JSON.stringify({
      name: '@product/tools-harness',
      private: true,
      scripts: {
        'generate:brand-artifacts': 'bun brand.ts',
        'generate:identity': 'bun identity.ts',
      },
    })
  );
  write(
    'platform/ui-shared/package.json',
    JSON.stringify({ name: '@platform/ui-shared', private: true })
  );
  write(
    'product/tools-harness/turbo.json',
    readFileSync(join(ROOT, 'product/tools-harness/turbo.json'), 'utf8')
  );
  write('turbo.json', readFileSync(join(ROOT, 'turbo.json'), 'utf8'));
  write('mise.toml', readFileSync(join(ROOT, 'mise.toml'), 'utf8'));
  write('tsconfig.base.json', '{}\n');
  write('turbo-host-key.json', '{"platform":"darwin","arch":"arm64"}\n');
}

function copyToolchainScripts(root: string): void {
  for (const script of [
    'native-toolchain.ts',
    'package-hosts.ts',
    'swift-task.ts',
    'xcode-task.ts',
  ])
    cpSync(
      join(ROOT, 'product/tools-harness/scripts', script),
      join(root, 'product/tools-harness/scripts', script),
      { recursive: true }
    );
}

function writeNativeFiles(root: string): void {
  const write = (path: string, text: string) =>
    writeFixtureFile(root, path, text);
  for (const dir of [LIB, UI, APP]) {
    write(
      `${dir}/package.json`,
      readFileSync(join(ROOT, dir, 'package.json'), 'utf8')
    );
    write(
      `${dir}/turbo.json`,
      readFileSync(join(ROOT, dir, 'turbo.json'), 'utf8')
    );
  }
  write(join(UI, 'Package.swift'), '// swift-tools-version: 6.0\n');
  write(join(UI, 'src/welcome.swift'), 'import SwiftUI\n');
  write(join(UI, 'tests/welcome-tests.swift'), 'import Testing\n');
  write(`${LIB}/Package.swift`, '// swift-tools-version: 6.0\n');
  write(`${LIB}/src/clock.swift`, 'public struct Clock {}\n');
  write(`${LIB}/tests/clock-tests.swift`, 'import Testing\n');
  write(`${APP}/src/app.swift`, 'import SwiftUI\n');
  write(
    'platform/other-shared/package.json',
    JSON.stringify({
      name: '@platform/other-shared',
      private: true,
      scripts: { test: 'bun test tests' },
    })
  );
  write('platform/other-shared/src/value.ts', 'export const value = 1;\n');
  write(
    'platform/assert-shared/package.json',
    JSON.stringify({
      name: '@platform/assert-shared',
      private: true,
      scripts: { test: 'bun test tests' },
    })
  );
  write(
    'platform/assert-shared/src/present.ts',
    'export const present = 1;\n'
  );
}

function commitFixture(root: string): void {
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '.'], { cwd: root });
  execFileSync(
    'git',
    ['-c', 'user.email=f@x', '-c', 'user.name=f', 'commit', '-qm', 'fixture'],
    { cwd: root }
  );
  execFileSync('bun', ['install', '--silent'], { cwd: root });
}

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'native-cache-keys-'));
  writeRootFiles(root);
  copyToolchainScripts(root);
  writeNativeFiles(root);
  commitFixture(root);
  return root;
}

function hashes(root: string): Map<string, string> {
  // regression: native-cache-fixture-remote-lookups
  const json = execFileSync(
    join(ROOT, 'node_modules/.bin/turbo'),
    [
      'run',
      'tc',
      'test',
      '--filter=./apps/*',
      '--filter=./platform/*',
      '--dry=json',
      '--framework-inference=false',
      '--cache=local:rw',
      '--no-daemon',
    ],
    {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, TURBO_TELEMETRY_DISABLED: '1' },
    }
  );
  const plan: unknown = JSON.parse(json);
  return new Map(
    present(jsonArrayField(plan, 'tasks'), 'turbo dry-run tasks')
      .filter((task) => jsonField(task, 'command') !== '<NONEXISTENT>')
      .map((task): [string, string] => [
        requiredString(task, 'taskId'),
        requiredString(task, 'hash'),
      ])
  );
}

function changed(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>
): readonly string[] {
  return [...after.keys()]
    .filter((id) => before.get(id) !== after.get(id))
    .sort();
}

// regression: native-cache-key-remote-lookup
test('a native library change reruns its app, a test change does not, and other packages stay cached', () => {
  const root = fixture();
  try {
    const base = hashes(root);
    expect(base.has('@apps/product-client-swift#test')).toBe(true);
    expect(base.has('@platform/other-shared#test')).toBe(true);

    writeFileSync(
      join(root, LIB, 'src/clock.swift'),
      'public struct Clock { }\n'
    );
    const source = hashes(root);
    expect(changed(base, source)).toEqual([
      '@apps/product-client-swift#test',
      '@platform/clock-shared-swift#tc',
      '@platform/clock-shared-swift#test',
    ]);

    writeFileSync(
      join(root, LIB, 'tests/clock-tests.swift'),
      'import Testing\n\n'
    );
    const clockTests = hashes(root);
    expect(changed(source, clockTests)).toEqual([
      '@platform/clock-shared-swift#tc',
      '@platform/clock-shared-swift#test',
    ]);
    writeFileSync(
      join(root, UI, 'src/welcome.swift'),
      'import SwiftUI\nstruct Landing {}\n'
    );
    expect(changed(clockTests, hashes(root))).toEqual([
      '@apps/product-client-swift#test',
      '@platform/ui-semantic-client-swift#tc',
      '@platform/ui-semantic-client-swift#test',
    ]);
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});

test('a native verdict never answers for another host or toolchain', () => {
  const root = fixture();
  try {
    const native = [
      '@apps/product-client-swift#test',
      '@platform/clock-shared-swift#tc',
      '@platform/clock-shared-swift#test',
      '@platform/ui-semantic-client-swift#tc',
      '@platform/ui-semantic-client-swift#test',
    ];
    const base = hashes(root);
    writeFileSync(
      join(root, 'turbo-host-key.json'),
      '{"platform":"linux","arch":"x64"}\n'
    );
    const host = hashes(root);
    expect(changed(base, host)).toEqual(native);
    const mise = readFileSync(join(root, 'mise.toml'), 'utf8');
    writeFileSync(
      join(root, 'mise.toml'),
      mise.replace(/xcode_version = "[^"]+"/, 'xcode_version = "0.0"')
    );
    expect(changed(host, hashes(root))).toEqual(expect.arrayContaining(native));
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});
