import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
} from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';

const SCRIPT = resolve(import.meta.dir, '../scripts/slo-failure-issues.ts');
const dir = mkdtempSync(join(tmpdir(), 'slo-failure-issues-'));

afterAll(() => removeTree(dir));

const repairSha = 'abcd'.repeat(10);
const failedSha = 'ef01'.repeat(10);
const since = '2025-01-01T00:00:00.000Z';
const updatedAt = '2025-01-01T00:10:00Z';
const testSource = [
  "import {test,expect} from 'bun:test';",
  "import {checkout} from './checkout';",
  "test('checkout completes', () => expect(checkout()).toBe(true));",
].join('\n');
const regression = {
  path: 'product/billing/billing-server/tests/checkout.test.ts',
  digest: createHash('sha256').update(testSource).digest('hex'),
  name: 'checkout completes',
};
const incident = {
  number: 99,
  body: `<!-- slo-failure:prd:checkout -->\n<!-- slo-failure-since:${since} -->`,
  closedAt: null,
  createdAt: '2025-01-01T00:00:10Z',
  updatedAt,
  state: 'OPEN',
};
const repair = {
  issue: incident.number,
  id: 'prd:checkout',
  openedAt: incident.createdAt,
  updatedAt,
  since,
  failedSha,
  repairSha,
  red: {
    ...regression,
    sha: failedSha,
    result: 'assertion-failure',
    at: '2025-01-01T00:01:00.000Z',
  },
  green: {
    ...regression,
    sha: repairSha,
    result: 'success',
    at: '2025-01-01T00:05:00.000Z',
  },
  verification: {
    sha: repairSha,
    result: 'success',
    at: '2025-01-01T00:07:00.000Z',
    run: '75',
  },
  deployment: {
    sha: repairSha,
    result: 'success',
    at: '2025-01-01T00:08:00.000Z',
  },
};
function fixtureKey(fill: number) {
  return createPrivateKey({
    format: 'der',
    type: 'pkcs8',
    key: Buffer.concat([
      Buffer.from('302e020100300506032b657004220420', 'hex'),
      Buffer.alloc(32, fill),
    ]),
  });
}
const fixtureSigner = fixtureKey(1);
const publicKey = createPublicKey(fixtureSigner)
  .export({ type: 'spki', format: 'der' })
  .toString('base64');

function signed(payload: unknown): string {
  const text = JSON.stringify(payload);
  return JSON.stringify({
    payload: text,
    signature: sign(null, Buffer.from(text), fixtureSigner).toString('base64'),
  });
}

function batch(measuredAt: string, workItemsDigest: string) {
  return {
    purpose: 'slo-repair-v1',
    repository: 'owner/repo',
    healthRun: 'https://github.test/owner/repo/actions/runs/91/attempts/1',
    measuredAt,
    workItemsDigest,
    repairs: [repair],
  };
}

function installMocks(root: string) {
  writeFileSync(join(root, 'view.json'), JSON.stringify(incident));
  writeFileSync(join(root, 'issues.json'), JSON.stringify([incident]));
  writeFileSync(join(root, 'test.ts'), testSource);
  const gh = join(root, 'gh');
  writeFileSync(
    gh,
    [
      '#!/bin/sh',
      `echo "$@" >> '${root}/calls'`,
      `[ "$2" = list ] && [ "$6" = open ] && cat '${root}/issues.json'`,
      `[ "$2" = view ] && cat '${root}/view.json'`,
      'exit 0',
    ].join('\n')
  );
  chmodSync(gh, 0o755);
  const git = join(root, 'git');
  writeFileSync(
    git,
    [
      '#!/bin/sh',
      `[ "$*" = 'show -s --format=%ct ${repairSha}' ] && echo '${String(Date.parse('2025-01-01T00:04:00Z') / 1000)}' && exit 0`,
      `[ "$*" = 'cat-file blob ${repairSha}:package.json' ] && echo '{"workspaces":["apps/*","product/*/*"]}' && exit 0`,
      `[ "$*" = 'cat-file blob ${repairSha}:product/billing/billing-server/package.json' ] && echo '{"name":"@product/billing-server"}' && exit 0`,
      `[ "$*" = 'cat-file blob ${repairSha}:${regression.path}' ] && cat '${root}/test.ts' && exit 0`,
      'exit 1',
    ].join('\n')
  );
  chmodSync(git, 0o755);
}

function runSync(root: string, receipt: string, key = publicKey) {
  writeFileSync(join(root, 'calls'), '');
  const run = spawnSync(process.execPath, [SCRIPT, '--dir', root], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${root}${delimiter}${process.env['PATH'] ?? ''}`,
      GITHUB_REPOSITORY: 'owner/repo',
      GITHUB_SERVER_URL: 'https://github.test',
      GITHUB_RUN_ID: '91',
      GITHUB_RUN_ATTEMPT: '1',
      GITHUB_SHA: repairSha,
      SLO_RECOVERY_CONFIRMED: 'true',
      SLO_REPAIR_RECEIPT: receipt,
      SLO_REPAIR_PUBLIC_KEY: key,
    },
  });
  return { ...run, calls: readFileSync(join(root, 'calls'), 'utf8') };
}

function fixture() {
  const root = mkdtempSync(join(dir, 'proof-'));
  installMocks(root);
  return { root, report: collectReport(root) };
}
function collectReport(dir: string) {
  writeFileSync(join(dir, 'failures-prd.json'), '[]');
  const collect = spawnSync(
    process.execPath,
    [resolve(import.meta.dir, '../scripts/health-alerts.ts'), '--dir', dir],
    { env: { ...process.env, GITHUB_STEP_SUMMARY: '' } }
  );
  expect(collect.status).toBe(0);
  const doc: unknown = JSON.parse(
    readFileSync(join(dir, 'work-items.json'), 'utf8')
  );
  if (
    !doc ||
    typeof doc !== 'object' ||
    !('generatedAt' in doc) ||
    typeof doc.generatedAt !== 'string'
  )
    throw new Error('missing collection timestamp');
  return batch(
    doc.generatedAt,
    createHash('sha256')
      .update(readFileSync(join(dir, 'work-items.json')))
      .digest('hex')
  );
}

test('issue lists larger than the default spawn buffer are read whole', () => {
  const history = Array.from({ length: 30 }, (_, at) => ({
    number: at + 1,
    body: 'x'.repeat(60_000),
    closedAt: null,
  }));
  installMocks(dir);
  writeFileSync(
    join(dir, 'issues.json'),
    JSON.stringify([...history, incident])
  );
  const run = runSync(dir, signed(collectReport(dir)));
  expect(run.stdout).toContain('0 opened, 0 updated, 1 closed');
  expect(run.status).toBe(0);
  expect(readFileSync(join(dir, 'calls'), 'utf8')).toContain('issue close 99');
});

test('invalid measurement files create a collection failure instead of an empty success', () => {
  const script = resolve(import.meta.dir, '../scripts/health-alerts.ts');
  const root = mkdtempSync(join(dir, 'incomplete-'));
  for (const body of [
    '{}',
    '[{}]',
    'null',
    '[{"environment":"dev","specUri":"test","slo":"test","window":"28d","detail":"test","readings":[],"check":{"kind":"objective"}}]',
  ]) {
    writeFileSync(join(root, 'failures-prd.json'), body);
    const run = spawnSync(process.execPath, [script, '--dir', root], {
      encoding: 'utf8',
      env: { ...process.env, SECRETS_ENV: 'prd' },
    });
    expect(run.status).toBe(1);
    expect(readFileSync(join(root, 'work-items.json'), 'utf8')).toContain(
      'prd:alert:health-alerts-error'
    );
  }
});

function exerciseRegression(root: string) {
  const path = join(root, regression.path);
  const cwd = dirname(path);
  mkdirSync(cwd, { recursive: true });
  writeFileSync(path, readFileSync(join(root, 'test.ts')));
  for (const repaired of [false, true]) {
    writeFileSync(
      join(cwd, 'checkout.ts'),
      `export function checkout(){return ${String(repaired)}}`
    );
    const result = spawnSync(process.execPath, ['test', './checkout.test.ts'], {
      cwd,
      encoding: 'utf8',
      timeout: 2000,
      env: { ...process.env, NO_COLOR: '1' },
    });
    const output = result.stdout + result.stderr;
    expect(output).toContain(regression.name);
    expect(result.status).toBe(repaired ? 0 : 1);
    expect(output).toContain(repaired ? '1 pass' : '1 fail');
    if (!repaired) expect(output).toContain('Received: false');
  }
}
test('a verified repair closes once, while stale, duplicate and reopened incidents require fresh evidence', () => {
  const { root, report } = fixture();
  const receipt = signed(report);
  exerciseRegression(root);
  const closed = runSync(root, receipt);
  expect(closed.status).toBe(0);
  expect(closed.calls).toContain('issue close 99');
  expect(closed.calls).toContain(repairSha);
  expect(closed.calls).toContain(regression.path);
  expect(closed.calls).toContain('actions/runs/75');
  writeFileSync(join(root, 'issues.json'), '[]');
  expect(runSync(root, receipt).calls).not.toContain('issue close');
  for (const open of [
    [{ ...incident, number: 100 }],
    [{ ...incident, createdAt: '2025-01-01T00:00:11Z' }],
    [{ ...incident, updatedAt: '2025-01-01T00:12:00Z' }],
    [incident, { ...incident, number: 100 }],
    [{ ...incident, body: incident.body.replace('prd:checkout', 'prd:login') }],
    [
      {
        ...incident,
        body: incident.body.replace(since, '2025-01-01T01:00:00.000Z'),
      },
    ],
  ]) {
    writeFileSync(join(root, 'issues.json'), JSON.stringify(open));
    expect(runSync(root, receipt).calls).not.toContain('issue view');
  }
  writeFileSync(join(root, 'issues.json'), JSON.stringify([incident]));
  writeFileSync(
    join(root, 'view.json'),
    JSON.stringify({ ...incident, state: 'CLOSED' })
  );
  const race = runSync(root, receipt);
  expect(race.status).toBe(1);
  expect(race.calls).not.toContain('issue close');
});

test('only the pinned verifier can approve this measurement and repair on this attempt', () => {
  const { root, report } = fixture();
  const other = createPublicKey(fixtureKey(2))
    .export({ type: 'spki', format: 'der' })
    .toString('base64');
  const receipt = signed(report);
  for (const input of [
    '',
    '{}',
    'invalid',
    receipt.replace('checkout', 'login'),
    signed({
      ...report,
      healthRun: report.healthRun.replace('attempts/1', 'attempts/2'),
    }),
    signed({ ...report, repository: 'owner/other' }),
    signed({ ...report, measuredAt: since }),
    signed({ ...report, workItemsDigest: 'e'.repeat(64) }),
    signed({ ...report, repairs: [repair, repair] }),
  ]) {
    const run = runSync(root, input);
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('Holding closure');
    expect(run.calls).not.toContain('issue close');
  }
  for (const key of [other, '', 'invalid'])
    expect(runSync(root, receipt, key).calls).not.toContain('issue close');
  writeFileSync(join(root, 'test.ts'), testSource + ' // substituted');
  expect(runSync(root, receipt).calls).not.toContain('issue close');
});

test('a signed assertion cannot substitute a different test, commit or failed gate', () => {
  const { root, report } = fixture();
  const { red, green, verification, deployment } = repair;
  for (const change of [
    { repairSha: failedSha },
    { red: { ...red, at: '2025-01-01T00:00:09.000Z' } },
    { red: { ...red, sha: repairSha } },
    { green: { ...green, at: '2025-01-01T00:03:59.000Z' } },
    {
      red: { ...red, path: 'product/play/../escape.test.ts' },
      green: { ...green, path: 'product/play/../escape.test.ts' },
    },
    { deployment: { ...deployment, at: '2999-01-01T00:06:00.000Z' } },
    { failedSha: repairSha, red: { ...red, sha: repairSha } },
    { red: { ...red, result: 'failure' } },
    { red: { ...red, at: '2025-01-01T00:04:00.000Z' } },
    { red: { ...red, at: '2024-01-01T00:01:00.000Z' } },
    { green: { ...green, sha: failedSha } },
    { green: { ...green, result: 'skipped' } },
    { green: { ...green, path: 'apps/product-ts/tests/unrelated.test.ts' } },
    { green: { ...green, digest: 'f'.repeat(64) } },
    { green: { ...green, name: 'another test' } },
    { verification: { ...verification, result: 'cancelled' } },
    { verification: { ...verification, run: '91' } },
    { verification: { ...verification, sha: failedSha } },
    { deployment: { ...deployment, result: 'failure' } },
    { deployment: { ...deployment, sha: failedSha } },
    { deployment: { ...deployment, at: '2025-01-01T00:06:00.000Z' } },
  ]) {
    const run = runSync(
      root,
      signed({ ...report, repairs: [{ ...repair, ...change }] })
    );
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('Holding closure');
    expect(run.calls).not.toContain('issue close');
  }
});
