import { describe, expect, test } from 'bun:test';
import { buildWorkItemsDocument } from '@product/infra-observability-server/alert-evidence';
import type { WorkItemsDocument } from '@product/infra-observability-server/alert-work-items';
import {
  ACTIVE_ALERT_COOLDOWN_MS,
  formatSloIssue,
  MAX_OPEN_SLO_ISSUES,
  planSloIssues,
  RESOLVED_COOLDOWN_MS,
  type SloIssue,
  sloIssueId,
  sloIssueTitle,
} from '@product/infra-observability-server/slo-failure-issues';
import type { ObjectiveFailure } from '@platform/openslo-shared/failure';
import { requiredValue } from './required-value';

const NOW = Date.parse('2026-12-08T07:00:00Z');
const RUN = {
  url: 'https://github.test/owner/repo/actions/runs/7',
  sha: 'abc123',
};

function failure(slo: string, environment = 'prd'): ObjectiveFailure {
  return {
    environment,
    specUri: `product/app-shell/specs/${slo}.openslo.yaml`,
    slo,
    sloDisplayName: `Display ${slo}`,
    sloDescription: null,
    check: { kind: 'objective', objective: 'At least 99.9% are good' },
    window: '28d',
    target: 0.999,
    observed: 0.99,
    considered: 1000,
    readings: [],
    budgetRemaining: null,
    response: null,
    detail: 'observed 0.99 vs target 0.999',
  };
}

function documentOf(
  failures: readonly ObjectiveFailure[],
  environments: readonly string[] = ['prd']
): WorkItemsDocument {
  return buildWorkItemsDocument({
    failures,
    environments,
    generatedAt: '2026-12-08T07:00:00.000Z',
    ports: {
      obs: () => ({ code: 1, stdout: '', stderr: 'unavailable' }),
      report: () => undefined,
      nowMs: () => NOW,
      deadlineMs: NOW + 60_000,
    },
  });
}

function itemOf(document: WorkItemsDocument, id: string) {
  return requiredValue(
    document.items.find((item) => item.id === id),
    `work item ${id}`
  );
}

function issueFor(
  document: WorkItemsDocument,
  id: string,
  number: number,
  closedAtMs: number | null = null
): SloIssue {
  return {
    number,
    openedAt: '2026-12-08T07:00:00Z',
    updatedAt: '2026-12-08T07:00:00Z',
    body: formatSloIssue({
      item: itemOf(document, id),
      run: RUN,
      previous: null,
      generatedAt: document.generatedAt,
    }),
    closedAtMs,
  };
}

describe('slo failure issue text', () => {
  const document = documentOf([failure('checkout')]);
  const item = itemOf(document, 'prd:checkout');

  test('the title names the environment and the objective', () => {
    expect(sloIssueTitle(item)).toBe('SLO failing in prd: Display checkout');
  });

  test('the body carries the identity marker, the run and the work item', () => {
    const body = formatSloIssue({
      item,
      run: RUN,
      previous: null,
      generatedAt: document.generatedAt,
    });
    expect(sloIssueId(body)).toBe('prd:checkout');
    expect(body).toContain(RUN.url);
    expect(body).toContain('**Failing checks**');
    expect(body).toContain('**Proves it fixed**');
  });

  test('a refreshed body keeps when the objective first failed', () => {
    const first = formatSloIssue({
      item,
      run: RUN,
      previous: null,
      generatedAt: '2026-12-01T07:00:00.000Z',
    });
    const later = formatSloIssue({
      item,
      run: RUN,
      previous: first,
      generatedAt: '2026-12-08T07:00:00.000Z',
    });
    expect(later).toContain('slo-failure-since:2026-12-01T07:00:00.000Z');
    expect(later).not.toContain('2026-12-08T07:00:00.000Z -->');
  });

  test('a body never leaks a credential in the failure detail', () => {
    const leaky = documentOf([
      {
        ...failure('checkout'),
        detail: 'postgresql://reader:hunter2-supersecret@db.example/neondb',
      },
    ]);
    const body = formatSloIssue({
      item: itemOf(leaky, 'prd:checkout'),
      run: RUN,
      previous: null,
      generatedAt: leaky.generatedAt,
    });
    expect(body).not.toContain('hunter2-supersecret');
  });
});

describe('opening and refreshing slo failure issues', () => {
  test('a new failing objective opens one issue', () => {
    const document = documentOf([failure('checkout')]);
    const plan = planSloIssues({
      document,
      open: [],
      closed: [],
      nowMs: NOW,
    });
    expect(plan.create.map((item) => item.id)).toEqual(['prd:checkout']);
    expect(plan.update).toEqual([]);
    expect(plan.close).toEqual([]);
  });

  test('a still failing objective refreshes its open issue instead of opening another', () => {
    const document = documentOf([failure('checkout')]);
    const open = issueFor(document, 'prd:checkout', 11);
    const plan = planSloIssues({
      document,
      open: [open],
      closed: [],
      nowMs: NOW,
    });
    expect(plan.create).toEqual([]);
    expect(plan.update.map((entry) => entry.issue.number)).toEqual([11]);
  });
});

const repairs = [
  {
    issue: 11,
    id: 'prd:checkout',
    since: '2026-12-08T07:00:00.000Z',
    openedAt: '2026-12-08T07:00:00Z',
    updatedAt: '2026-12-08T07:00:00Z',
    repairSha: 'f'.repeat(40),
    failedSha: 'd'.repeat(40),
    regression: 'apps/stack/tests/checkout.test.ts',
    digest: 'e'.repeat(64),
    verificationRun: '75',
  },
];
describe('closing slo failure issues', () => {
  test('a recovered objective without a verified repair keeps its slot', () => {
    const open = issueFor(
      documentOf([failure('checkout')]),
      'prd:checkout',
      11
    );
    const plan = planSloIssues({
      confirmedRecovery: true,
      document: documentOf([]),
      open: [open],
      closed: [],
      nowMs: NOW,
    });
    expect(plan.close).toEqual([]);
    expect(plan.held).toEqual([open]);
  });
  test('a recovered objective with a verified repair closes its issue', () => {
    const before = documentOf([failure('checkout')]);
    const open = issueFor(before, 'prd:checkout', 11);
    const plan = planSloIssues({
      confirmedRecovery: true,
      repairs,
      document: documentOf([], ['prd']),
      open: [open],
      closed: [],
      nowMs: NOW,
    });
    expect(plan.close.map(({ issue }) => issue.number)).toEqual([11]);
  });

  test('an environment Health did not measure never closes its issues', () => {
    const before = documentOf([failure('checkout')]);
    const open = issueFor(before, 'prd:checkout', 11);
    const plan = planSloIssues({
      confirmedRecovery: true,
      repairs,
      document: documentOf([], ['dev']),
      open: [open],
      closed: [],
      nowMs: NOW,
    });
    expect(plan.close).toEqual([]);
  });

  test('an issue that is not an SLO issue marker is left alone', () => {
    const plan = planSloIssues({
      confirmedRecovery: true,
      repairs,
      document: documentOf([], ['prd']),
      open: [{ number: 3, body: 'hand written', closedAtMs: null }],
      closed: [],
      nowMs: NOW,
    });
    expect(plan.close).toEqual([]);
  });
});

describe('SLO cooldown after recovery', () => {
  test('a recently closed issue holds off a replacement, an old one does not', () => {
    const document = documentOf([failure('checkout')]);
    const recent = issueFor(document, 'prd:checkout', 5, NOW - 60_000);
    const old = issueFor(
      document,
      'prd:checkout',
      6,
      NOW - RESOLVED_COOLDOWN_MS - 1
    );
    const held = planSloIssues({
      document,
      open: [],
      closed: [recent, old],
      nowMs: NOW,
    });
    expect(held.create).toEqual([]);
    expect(held.recentlyResolved.map((item) => item.id)).toEqual([
      'prd:checkout',
    ]);
    const reopened = planSloIssues({
      document,
      open: [],
      closed: [old],
      nowMs: NOW,
    });
    expect(reopened.create.map((item) => item.id)).toEqual(['prd:checkout']);
  });
});

describe('limiting slo failure issues', () => {
  test('the same objective failing in two environments is two issues', () => {
    const document = documentOf(
      [failure('checkout', 'prd'), failure('checkout', 'stg')],
      ['prd', 'stg']
    );
    const plan = planSloIssues({
      document,
      open: [],
      closed: [],
      nowMs: NOW,
    });
    expect(plan.create.map((item) => item.id).sort()).toEqual([
      'prd:checkout',
      'stg:checkout',
    ]);
  });

  test('issues beyond the open cap are left to the Health work items', () => {
    const names = Array.from(
      { length: MAX_OPEN_SLO_ISSUES + 2 },
      (_, index) => `slo-${String(index)}`
    );
    const document = documentOf(names.map((name) => failure(name)));
    const plan = planSloIssues({
      document,
      open: [],
      closed: [],
      nowMs: NOW,
    });
    expect(plan.create).toHaveLength(MAX_OPEN_SLO_ISSUES);
    expect(plan.overflow).toHaveLength(2);
  });

  test('already open issues count against the cap', () => {
    const names = Array.from(
      { length: MAX_OPEN_SLO_ISSUES + 1 },
      (_, index) => `slo-${String(index)}`
    );
    const document = documentOf(names.map((name) => failure(name)));
    const open = names
      .slice(0, MAX_OPEN_SLO_ISSUES)
      .map((name, index) => issueFor(document, `prd:${name}`, index + 1));
    const plan = planSloIssues({ document, open, closed: [], nowMs: NOW });
    expect(plan.create).toEqual([]);
    expect(plan.update).toHaveLength(MAX_OPEN_SLO_ISSUES);
    const duplicates = open.map(({ number }) =>
      issueFor(document, 'prd:slo-0', number)
    );
    const blocked = planSloIssues({
      document,
      open: duplicates,
      closed: [],
      nowMs: NOW,
    });
    expect(blocked.create).toEqual([]);
    expect(blocked.overflow).toHaveLength(MAX_OPEN_SLO_ISSUES);
    expect(plan.overflow).toHaveLength(1);
  });
});

function sampleAlertWorkItem(
  id: string,
  severity: 'page' | 'ticket',
  kind: 'alert' | 'objective'
): WorkItemsDocument['items'][number] {
  return {
    id,
    environment: 'prd',
    slo: id.replace(/^prd:/, ''),
    title: id,
    specUri: 'product/app-shell/specs/healthy-devices.openslo.yaml',
    whatIsBroken: 'broken',
    owner: 'runtime',
    runbook: null,
    investigate: null,
    checks: [
      {
        id: `${id}:check`,
        kind,
        name: id,
        severity: kind === 'alert' ? severity : null,
        detail: 'detail',
      },
    ],
    numbers: {
      window: '7d',
      target: 0.999,
      observed: 0.99,
      considered: 100,
      budgetRemaining: 0,
      burnRates: [],
    },
    evidence: {
      command: null,
      status: 'skipped',
      note: null,
      routes: [],
      messages: [],
      traces: [],
      truncated: [],
    },
    inspect: [],
    provesFixed: [],
  };
}

test('raises open issue cap to 12 and prioritizes page severity over ticket items', () => {
  expect(MAX_OPEN_SLO_ISSUES).toBe(12);
  const items = Array.from({ length: 14 }, (_, i) =>
    sampleAlertWorkItem(
      `prd:slo-${String(i).padStart(2, '0')}`,
      i >= 10 ? 'page' : 'ticket',
      'alert'
    )
  );
  const plan = planSloIssues({
    document: {
      version: 1,
      generatedAt: '2026-01-01T00:00:00Z',
      environments: ['prd'],
      items,
    },
    open: [],
    closed: [],
    nowMs: 10_000_000,
  });
  expect(plan.create).toHaveLength(12);
  const createdIds = plan.create.map((i) => i.id);
  for (let i = 10; i < 14; i++) {
    expect(createdIds).toContain(`prd:slo-${String(i).padStart(2, '0')}`);
  }
});

test('re-queues active alert items after ACTIVE_ALERT_COOLDOWN_MS while holding objective items for RESOLVED_COOLDOWN_MS', () => {
  const now = 500_000_000;
  const alertItem = sampleAlertWorkItem('prd:alert-item', 'page', 'alert');
  const objItem = sampleAlertWorkItem('prd:obj-item', 'ticket', 'objective');
  const closed: SloIssue[] = [
    {
      number: 1,
      body: '<!-- slo-failure:prd:alert-item -->',
      closedAtMs: now - ACTIVE_ALERT_COOLDOWN_MS - 60_000,
    },
    {
      number: 2,
      body: '<!-- slo-failure:prd:obj-item -->',
      closedAtMs: now - ACTIVE_ALERT_COOLDOWN_MS - 60_000,
    },
  ];
  const plan = planSloIssues({
    document: {
      version: 1,
      generatedAt: '2026-01-01T00:00:00Z',
      environments: ['prd'],
      items: [alertItem, objItem],
    },
    open: [],
    closed,
    nowMs: now,
  });
  expect(plan.create.map((i) => i.id)).toEqual(['prd:alert-item']);
  expect(plan.recentlyResolved.map((i) => i.id)).toEqual(['prd:obj-item']);
});

// regression: unmeasured-alerts-refiled-as-active
test('an alert that measured nothing does not refile a closed issue as if it were burning', () => {
  const unmeasured: ObjectiveFailure = {
    ...failure('reconnecting'),
    check: {
      kind: 'alert',
      policy: 'reconnecting-fast-burn',
      severity: 'page',
    },
    observed: null,
    considered: null,
    detail: 'no evidence: no events were counted',
    noEvidence: true,
  };
  const measured: ObjectiveFailure = {
    ...unmeasured,
    check: {
      kind: 'alert',
      policy: 'reconnecting-slow-burn',
      severity: 'page',
    },
    detail: 'PAGE reconnecting is firing',
    noEvidence: undefined,
  };
  const closedAgo = (ms: number): readonly SloIssue[] => [
    {
      number: 1,
      body: '<!-- slo-failure:prd:reconnecting -->',
      closedAtMs: NOW - ms,
    },
  ];
  const plan = (failures: readonly ObjectiveFailure[], agoMs: number) =>
    planSloIssues({
      document: documentOf(failures),
      open: [],
      closed: closedAgo(agoMs),
      nowMs: NOW,
    });
  const afterActiveCooldown = ACTIVE_ALERT_COOLDOWN_MS + 60_000;

  expect(plan([unmeasured], afterActiveCooldown).create).toEqual([]);
  expect(
    plan([unmeasured], RESOLVED_COOLDOWN_MS + 1).create.map((item) => item.id)
  ).toEqual(['prd:reconnecting']);
  expect(
    plan([unmeasured, measured], afterActiveCooldown).create.map(
      (item) => item.id
    )
  ).toEqual(['prd:reconnecting']);
});

test('only fresh, conclusive measurements release an incident slot', () => {
  const before = documentOf([failure('checkout')]);
  const open = [issueFor(before, 'prd:checkout', 11)];
  const document = documentOf([]);
  const input = { document, open, closed: [], nowMs: NOW, repairs };
  expect(planSloIssues(input).close).toEqual([]);
  expect(planSloIssues({ ...input, confirmedRecovery: false }).close).toEqual(
    []
  );
  for (const generatedAt of [
    'invalid',
    new Date(NOW - 901000).toISOString(),
    new Date(NOW + 1).toISOString(),
  ]) {
    expect(
      planSloIssues({
        ...input,
        confirmedRecovery: true,
        document: { ...document, generatedAt },
      }).close
    ).toEqual([]);
  }
  const unseen = documentOf([{ ...failure('other'), noEvidence: true }]);
  const plan = planSloIssues({
    ...input,
    confirmedRecovery: true,
    document: unseen,
  });
  expect(plan.close).toEqual([]);
  expect(plan.create.map((item) => item.id)).toEqual(['prd:other']);
});
