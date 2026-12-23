import { expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gcDevOwner } from '@pkgs/dev-owner-server-ts/dev-owner-gc';
import { spawnOwned } from '@pkgs/dev-owner-server-ts/dev-owner-spawn';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';

// regression: dev-owner-shell-command-from-path
test('gated launch execs an absolute path with shell metacharacters as one program', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'owner-gate-')));
  const folder = join(root, 'name; echo injected');
  const injected = join(root, 'injected');
  const output = join(root, 'out.txt');
  const payload = `ok; echo injected > ${injected}`;
  mkdirSync(folder);
  const script = join(folder, 'argv.js');
  const command = join(folder, 'node; echo injected');
  writeFileSync(
    script,
    'require("node:fs").writeFileSync(process.argv[3], process.argv[2] ?? "")\n'
  );
  symlinkSync(process.execPath, command);
  const spawnSource = readFileSync(
    join(import.meta.dirname, '../src/dev-owner-spawn.ts'),
    'utf8'
  );
  const hookSource = readFileSync(
    join(import.meta.dirname, '../src/dev-owner-hook.cjs'),
    'utf8'
  );
  expect(spawnSource.includes('/bin/sh')).toBe(false);
  expect(hookSource.includes('/bin/sh')).toBe(false);
  expect(spawnSource.includes('kill -STOP')).toBe(false);
  expect(hookSource.includes('kill -STOP')).toBe(false);
  const child = spawnOwned(command, [script, payload, output], {
    env: {
      ...process.env,
      DEV_OWNER_ROOT: root,
      DEV_OWNER_BOOT: 'gate-fixture',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr?.on('data', (chunk: Buffer | string) => {
    stderr += chunk.toString();
  });
  try {
    const code = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    expect(stderr).toBe('');
    expect(code).toBe(0);
    expect(readFileSync(output, 'utf8')).toBe(payload);
    expect(existsSync(injected)).toBe(false);
  } finally {
    await gcDevOwner(root, true);
    removeTree(root, { whenLocked: 'leave' });
  }
});
