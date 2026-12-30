import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  nextOwnerPort,
  recordOwnerPort,
} from '@platform/dev-owner-server/dev-owner-ports';
import { removeTree } from '@platform/fs-server/remove-tree';

function inOwnerRoot(run: (root: string) => void): void {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'port-owner-')));
  const old = {
    root: process.env['DEV_OWNER_ROOT'],
    enabled: process.env['DEV_OWNER_PORTS'],
  };
  try {
    process.env['DEV_OWNER_ROOT'] = root;
    process.env['DEV_OWNER_PORTS'] = '1';
    const directory = join(root, '.cache/dev-owner');
    mkdirSync(directory, { recursive: true });
    run(directory);
  } finally {
    if (old.root === undefined) delete process.env['DEV_OWNER_ROOT'];
    else process.env['DEV_OWNER_ROOT'] = old.root;
    if (old.enabled === undefined) delete process.env['DEV_OWNER_PORTS'];
    else process.env['DEV_OWNER_PORTS'] = old.enabled;
    removeTree(root);
  }
}

test.each([-1, 1.5, 65536])(
  'invalid cached port %s uses ephemeral allocation',
  (port) => {
    inOwnerRoot((directory) => {
      writeFileSync(join(directory, 'ports.json'), JSON.stringify([port]));
      expect(nextOwnerPort()).toBe(0);
    });
  }
);

test('port allocations are indexed independently for each checkout', () => {
  inOwnerRoot((first) => {
    writeFileSync(join(first, 'ports.json'), '[10101,10102]');
    expect(nextOwnerPort()).toBe(10101);
    recordOwnerPort(10101);
    inOwnerRoot((second) => {
      writeFileSync(join(second, 'ports.json'), '[20201,20202]');
      expect(nextOwnerPort()).toBe(20201);
    });
    expect(nextOwnerPort()).toBe(10102);
  });
});
