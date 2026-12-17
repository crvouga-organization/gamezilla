import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { buildWorkItemsDocument } from '@libs/observability-server-ts/alert-evidence';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';

const SCRIPT = resolve(import.meta.dir, '../scripts/slo-failure-issues.ts');
const dir = mkdtempSync(join(tmpdir(), 'slo-failure-issues-'));

afterAll(() => removeTree(dir));

test('issue lists larger than the default spawn buffer are read whole', () => {
  const history = Array.from({ length: 30 }, (_, at) => ({
    number: at + 1,
    body: 'x'.repeat(60_000),
    closedAt: null,
  }));
  const met = {
    number: 99,
    body: '<!-- slo-failure:prd:checkout -->',
    closedAt: null,
  };
  writeFileSync(join(dir, 'issues.json'), JSON.stringify([...history, met]));
  writeFileSync(
    join(dir, 'work-items.json'),
    JSON.stringify(
      buildWorkItemsDocument({
        failures: [],
        environments: ['prd'],
        generatedAt: '2026-12-08T07:00:00.000Z',
        ports: {
          obs: () => ({ code: 1, stdout: '', stderr: 'unavailable' }),
          report: () => undefined,
          nowMs: () => 0,
          deadlineMs: 0,
        },
      })
    )
  );
  const gh = join(dir, 'gh');
  writeFileSync(
    gh,
    [
      '#!/bin/sh',
      `echo "$1 $2 $3" >> '${dir}/calls'`,
      `[ "$2" = list ] && cat '${dir}/issues.json'`,
      'exit 0',
      '',
    ].join('\n')
  );
  chmodSync(gh, 0o755);

  const run = spawnSync(process.execPath, [SCRIPT, '--dir', dir], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}${delimiter}${process.env['PATH'] ?? ''}`,
      GITHUB_REPOSITORY: 'owner/repo',
    },
  });

  expect(run.stdout).toContain('0 opened, 0 updated, 1 closed');
  expect(run.status).toBe(0);
  expect(readFileSync(join(dir, 'calls'), 'utf8')).toContain('issue close 99');
});
