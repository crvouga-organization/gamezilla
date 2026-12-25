import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  readWorkspaces,
  workspaceByName,
} from '@platform/fs-server/workspaces';
import {
  REPO_ROOT,
  SECRETS_PKG_ROOT,
} from '@product/infra-secrets-server/paths';

describe('secrets paths', () => {
  test('the package root owns the secrets manifest', () => {
    expect(SECRETS_PKG_ROOT).toBe(
      workspaceByName(
        readWorkspaces(REPO_ROOT),
        '@product/infra-secrets-server'
      ).directory
    );
    expect(existsSync(join(SECRETS_PKG_ROOT, 'package.json'))).toBe(true);
  });

  test('the repo root holds package.json', () => {
    expect(existsSync(join(REPO_ROOT, 'package.json'))).toBe(true);
  });
});
