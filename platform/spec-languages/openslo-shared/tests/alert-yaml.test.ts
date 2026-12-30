import { expect, test } from 'bun:test';
import type { AlertBundle } from '@platform/openslo-shared/alert-policy';
import { renderAlertDocuments } from '@platform/openslo-shared/alert-yaml';

test('renders targets, conditions and policies with every optional field', () => {
  const bundle: AlertBundle = {
    targets: [
      {
        name: 'pager',
        displayName: 'Pager',
        description: 'On-call phone',
        target: 'pager-duty',
      },
    ],
    conditions: [
      {
        name: 'fast-burn',
        displayName: 'Fast burn',
        description: 'Burning fast',
        severity: 'critical',
        op: 'gt',
        threshold: 14.4,
        lookbackWindow: '1h',
        alertAfter: '5m',
      },
    ],
    policies: [
      {
        name: 'checkout-alerts',
        displayName: 'Checkout alerts',
        description: 'Defend checkout availability',
        alertWhenNoData: true,
        alertWhenResolved: false,
        alertWhenBreaching: true,
        conditions: ['fast-burn', 'slow-burn'],
        notificationTargets: ['pager'],
        labels: { team: ['checkout'], severity: ['critical', 'warning'] },
      },
    ],
  };
  const rendered = renderAlertDocuments(bundle);
  expect(rendered).toContain('description: "On-call phone"');
  expect(rendered).toContain('description: "Burning fast"');
  expect(rendered).toContain('alertAfter: "5m"');
  expect(rendered).toContain('description: "Defend checkout availability"');
  expect(rendered).toContain('annotations:');
  expect(rendered).toContain('team: checkout');
  expect(rendered).toContain('- targetRef: pager');
  expect(rendered.endsWith('\n')).toBe(true);
});

test('omits optional fields and annotations when they are absent', () => {
  const bundle: AlertBundle = {
    targets: [
      {
        name: 'chat',
        displayName: null,
        description: null,
        target: 'chat-ops',
      },
    ],
    conditions: [
      {
        name: 'slow-burn',
        displayName: null,
        description: null,
        severity: 'warning',
        op: 'gte',
        threshold: 6,
        lookbackWindow: '6h',
        alertAfter: null,
      },
    ],
    policies: [
      {
        name: 'quiet-alerts',
        displayName: null,
        description: null,
        alertWhenNoData: false,
        alertWhenResolved: true,
        alertWhenBreaching: false,
        conditions: ['slow-burn'],
        notificationTargets: [],
        labels: {},
      },
    ],
  };
  const rendered = renderAlertDocuments(bundle);
  expect(rendered).not.toContain('description:');
  expect(rendered).not.toContain('alertAfter:');
  expect(rendered).not.toContain('annotations:');
  expect(rendered).not.toContain('labels:');
  expect(rendered).toContain('op: gte');
});
