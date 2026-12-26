import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { createPrivateKey } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';

const SCRIPT = resolve(import.meta.dir, '../scripts/slo-repair-receipt.ts');
const dir = mkdtempSync(join(tmpdir(), 'slo-repair-receipt-'));

test('no signing key is a no-op so closure stays held', () => {
  const out = join(dir, 'receipt.json');
  const run = spawnSync(process.execPath, [SCRIPT, '--out', out], {
    encoding: 'utf8',
    env: { ...process.env, SLO_REPAIR_SIGNING_KEY: '' },
  });
  expect(run.status).toBe(0);
  expect(run.stdout).toContain('not provisioned');
});

test('a provisioned key without measured work items fails instead of signing nothing', () => {
  const key = createPrivateKey({
    format: 'der',
    type: 'pkcs8',
    key: Buffer.concat([
      Buffer.from('302e020100300506032b657004220420', 'hex'),
      Buffer.alloc(32, 1),
    ]),
  });
  const run = spawnSync(
    process.execPath,
    [SCRIPT, '--dir', join(dir, 'empty'), '--out', join(dir, 'receipt.json')],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        SLO_REPAIR_SIGNING_KEY: key
          .export({ type: 'pkcs8', format: 'der' })
          .toString('base64'),
        GITHUB_REPOSITORY: 'owner/repo',
        GITHUB_RUN_ID: '1',
        GITHUB_RUN_ATTEMPT: '1',
      },
    }
  );
  expect(run.status).toBe(1);
  expect(run.stdout).toContain('No work items were written');
});

afterAll(() => removeTree(dir));
