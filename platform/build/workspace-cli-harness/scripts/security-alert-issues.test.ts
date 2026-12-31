import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  codeqlSetupError,
  codeScanningAlertFromApi,
  DISABLED_DETECTORS,
  planSecurityAlerts,
  type SecurityIssue,
  secretScanningAlertFromApi,
} from './security-alert-plan';

const ROOT = join(import.meta.dirname, '../../../..');

function codeAlert(number: number, ruleId = 'js/sql-injection') {
  return {
    number,
    ruleId,
    severity: 'high',
    tool: 'CodeQL',
    path: 'product/play/app/query.ts',
    line: 40,
    message: 'Query is built from request input.',
    url: `https://example.test/code-scanning/${String(number)}`,
  };
}

function issue(number: number, key: string, body = ''): SecurityIssue {
  return {
    number,
    body: body === '' ? `<!-- security-alert:${key} -->\n` : body,
  };
}

test('code quality stays disabled and is not queued', () => {
  expect(DISABLED_DETECTORS).toEqual(['code-quality']);
  expect(
    codeScanningAlertFromApi({
      number: 1,
      html_url: 'https://example.test/1',
      rule: { id: 'style', severity: 'note' },
      tool: { name: 'Code Quality' },
      most_recent_instance: {
        message: { text: 'unused' },
        location: { path: 'a.ts', start_line: 1 },
      },
    })
  ).toBeNull();
  const plan = planSecurityAlerts({
    codeScanningAvailable: true,
    codeAlerts: [],
    defaultSetupState: 'configured',
    analysisError: null,
    secretAlerts: [],
    secretBacklog: 'absent',
    openIssues: [],
  });
  expect(plan.create).toEqual([]);
});

test('an open code scanning alert becomes one issue and a repeat is a no-op', () => {
  const alert = codeAlert(12);
  const created = planSecurityAlerts({
    codeScanningAvailable: true,
    codeAlerts: [alert],
    defaultSetupState: 'configured',
    analysisError: null,
    secretAlerts: [],
    secretBacklog: 'closed',
    openIssues: [],
  });
  expect(created.create).toHaveLength(1);
  const item = created.create[0];
  if (item === undefined) throw new Error('missing issue');
  expect(item.key).toBe('code:12');
  expect(item.title).toBe(
    'Code scanning js/sql-injection at product/play/app/query.ts'
  );
  expect(item.body).toContain('<!-- security-alert:code:12 -->');
  expect(item.body).toContain(alert.message);
  expect(item.body).toContain('product/play/app/query.ts:40');
  expect(item.body).toContain(alert.url);
  const again = planSecurityAlerts({
    codeScanningAvailable: true,
    codeAlerts: [alert],
    defaultSetupState: 'configured',
    analysisError: null,
    secretAlerts: [],
    secretBacklog: 'closed',
    openIssues: [{ number: 9, body: item.body }],
  });
  expect(again.create).toEqual([]);
  expect(again.update).toEqual([]);
  expect(again.close).toEqual([]);
});

test('an earlier issue template is refreshed in place only when the scanner is readable', () => {
  const input = {
    codeAlerts: [codeAlert(12)],
    defaultSetupState: 'configured',
    analysisError: null,
    secretAlerts: [],
    secretBacklog: 'closed',
    openIssues: [issue(9, 'code:12')],
  } as const;
  const refresh = planSecurityAlerts({ ...input, codeScanningAvailable: true });
  expect(refresh.create).toEqual([]);
  expect(refresh.close).toEqual([]);
  expect(refresh.update).toHaveLength(1);
  expect(refresh.update[0]?.number).toBe(9);
  expect(refresh.update[0]?.item.body).toContain(codeAlert(12).url);
  expect(
    planSecurityAlerts({ ...input, codeScanningAvailable: false })
  ).toEqual({
    create: [],
    update: [],
    close: [],
  });
});

test('a fixed code scanning alert closes its issue', () => {
  const plan = planSecurityAlerts({
    codeScanningAvailable: true,
    codeAlerts: [],
    defaultSetupState: 'configured',
    analysisError: null,
    secretAlerts: [],
    secretBacklog: 'closed',
    openIssues: [issue(9, 'code:12')],
  });
  expect(plan.close).toEqual([9]);
});

test('a CodeQL configuration error is queued and a disabled setup is not', () => {
  expect(
    codeqlSetupError({
      defaultSetupState: 'configured',
      analysisError: 'CodeQL is reporting errors',
    })
  ).toBe('CodeQL is reporting errors');
  expect(
    codeqlSetupError({
      defaultSetupState: 'not-configured',
      analysisError: 'CodeQL is reporting errors',
    })
  ).toBeNull();
  const open = planSecurityAlerts({
    codeScanningAvailable: true,
    codeAlerts: [codeAlert(4)],
    defaultSetupState: 'configured',
    analysisError: 'CodeQL is reporting errors',
    secretAlerts: [],
    secretBacklog: 'closed',
    openIssues: [],
  });
  expect(open.create.map((item) => item.key)).toEqual([
    'code:4',
    'codeql:setup',
  ]);
  expect(open.create[1]?.body).toContain('CodeQL is reporting errors');
  const off = planSecurityAlerts({
    codeScanningAvailable: true,
    codeAlerts: [],
    defaultSetupState: 'not-configured',
    analysisError: 'stale',
    secretAlerts: [],
    secretBacklog: 'closed',
    openIssues: [issue(3, 'codeql:setup')],
  });
  expect(off.close).toEqual([3]);
});

test('secret alerts the token can read are queued, and a blind token files one backlog once', () => {
  const visible = planSecurityAlerts({
    codeScanningAvailable: true,
    codeAlerts: [],
    defaultSetupState: null,
    analysisError: null,
    secretAlerts: [
      {
        number: 2,
        secretType: 'Generic',
        path: 'see the alert',
        url: 'https://example.test/secret/2',
      },
    ],
    secretBacklog: 'open',
    openIssues: [issue(8, 'secret:backlog')],
  });
  expect(visible.create.map((item) => item.key)).toEqual(['secret:2']);
  expect(visible.create[0]?.body).not.toContain('secret value:');
  expect(visible.close).toEqual([8]);
  const parsed = secretScanningAlertFromApi({
    number: 2,
    secret_type_display_name: 'Generic',
    html_url: 'https://example.test/secret/2',
    secret: 'do-not-copy-this-value',
  });
  expect(parsed?.secretType).toBe('Generic');
  expect(JSON.stringify(parsed)).not.toContain('do-not-copy-this-value');
  const first = planSecurityAlerts({
    codeScanningAvailable: true,
    codeAlerts: [],
    defaultSetupState: null,
    analysisError: null,
    secretAlerts: null,
    secretBacklog: 'absent',
    openIssues: [],
  });
  expect(first.create.map((item) => item.key)).toEqual(['secret:backlog']);
  const done = planSecurityAlerts({
    codeScanningAvailable: true,
    codeAlerts: [],
    defaultSetupState: null,
    analysisError: null,
    secretAlerts: null,
    secretBacklog: 'closed',
    openIssues: [],
  });
  expect(done.create).toEqual([]);
});

test('the workflow queues alerts on main and does not enable code quality', () => {
  const workflow = readFileSync(
    join(ROOT, '.github/workflows/ops-security-alerts.yml'),
    'utf8'
  );
  expect(workflow).toContain('security-alert-issues.ts');
  expect(workflow).toContain('issues: write');
  expect(workflow).toContain('security-events: read');
  expect(workflow).toContain("github.ref == 'refs/heads/main'");
  expect(workflow).not.toContain('code-quality');
  expect(workflow).not.toContain('pull-requests: write');
});
