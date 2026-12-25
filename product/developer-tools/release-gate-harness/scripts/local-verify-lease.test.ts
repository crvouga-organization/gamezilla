import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { openLocalVerifyLease } from '@platform/workspace-cli-harness/local-verify-lease';
import {
  localVerifyLeasePath,
  verificationNamespace,
} from '@platform/workspace-cli-harness/local-verify-path';
import { NAMESPACE } from '@product/product-identity-shared/product-identity';
import fixture from '@product/product-identity-shared-neutral/fixtures/verification-identity.json' with {
  type: 'json',
};

test('independent connections share admission and closing an owner recovers its lock', () => {
  const home = mkdtempSync(join(tmpdir(), 'local-verify-lease-'));
  const path = localVerifyLeasePath(home);
  const a = openLocalVerifyLease(path);
  const b = openLocalVerifyLease(path);
  const c = openLocalVerifyLease(path);
  try {
    expect(a.tryAcquire()).toBe(true);
    expect(b.tryAcquire()).toBe(false);
    expect(c.tryAcquire()).toBe(false);
    b.close();
    expect(c.tryAcquire()).toBe(false);
    a.close();
    expect(c.tryAcquire()).toBe(true);
    c.close();
    const next = openLocalVerifyLease(path);
    try {
      expect(next.tryAcquire()).toBe(true);
    } finally {
      next.close();
    }
  } finally {
    a.close();
    b.close();
    c.close();
    removeTree(home, { whenLocked: 'leave' });
  }
});

test('the lease location depends on the user home, not checkout or TMPDIR', () => {
  expect(localVerifyLeasePath('/user')).toBe(
    join('/user', '.cache', NAMESPACE, 'local-verify.sqlite')
  );
});

test('the verification lease uses the fixture only until an identity is configured', () => {
  const root = mkdtempSync(join(tmpdir(), 'lease-namespace-'));
  try {
    const dir = join(root, 'product/brand/product-identity-shared-neutral');
    mkdirSync(join(dir, 'fixtures'), { recursive: true });
    writeFileSync(
      join(dir, 'fixtures/verification-identity.json'),
      JSON.stringify(fixture)
    );
    expect(verificationNamespace(root)).toBe(fixture.technical.namespace);
    const configured = join(dir, 'product-identity.json');
    writeFileSync(
      configured,
      JSON.stringify({ technical: { namespace: 'custom' } })
    );
    expect(verificationNamespace(root)).toBe('custom');
    writeFileSync(configured, '{}');
    expect(() => verificationNamespace(root)).toThrow(
      'Invalid verification namespace'
    );
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});
