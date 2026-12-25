import { describe, expect, test } from 'bun:test';
import { alertedObjective } from '@platform/openslo-shared/alert-policy';
import { renderAlertDocuments } from '@platform/openslo-shared/alert-yaml';
import { parseOpenSlo } from '@platform/openslo-shared/parse';
import type { AlertRule } from '@product/infra-observability-server/alert-rule';
import { alertRules } from '@product/infra-observability-server/alert-rules';
import {
  budgetSpentRules,
  failureCountRules,
} from '@product/infra-observability-server/companion-alerts';
import {
  ALERTS_SOURCE_PREFIX,
  metricBackedSlos,
  metricIndicatorOf,
  runbookFor,
  sloAlertBundle,
  tierOf,
  tiersFor,
} from '@product/infra-observability-server/slo-alerts';
import { ruleIssues } from '@product/infra-observability-server/slo-checks';
import { requiredValue } from './required-value';
import { objectiveFiles, readRepoFile } from './specs';

const POLICIES_FILE =
  'product/infrastructure/infra-observability-server/slo-alert-policies.openslo.yaml';
const FIX =
  'bun run product/infrastructure/infra-observability-server/scripts/slo-generate.ts';

const ALL_DOCS = objectiveFiles().map((file) => file.doc);
const ALL_SLOS = metricBackedSlos(ALL_DOCS);
const ALL_RULES = alertRules(ALL_DOCS);
const isEvidenceWatch = (rule: AlertRule) =>
  rule.name.startsWith('Evidence quiet for ');
const good: AlertRule = requiredValue(ALL_RULES[0], 'an alert rule');

// regression: alert-rules-hand-written
describe('the generated alert policies', () => {
  test(`match the objective files and catalog; fix drift with: ${FIX}`, () => {
    expect(readRepoFile(POLICIES_FILE)).toBe(
      renderAlertDocuments(sloAlertBundle(ALL_DOCS))
    );
  });

  test('state their policies as OpenSLO that reads back strictly, notifying only the GitHub job', () => {
    const parsed = parseOpenSlo(readRepoFile(POLICIES_FILE));
    if (!parsed.ok) throw new Error(parsed.issues.join('\n'));
    const names = parsed.doc.alertPolicies.map((p) => p.name);
    expect(names).toHaveLength(
      ALL_SLOS.reduce((sum, slo) => sum + tiersFor(slo).length, 0)
    );
    expect(new Set(names).size).toBe(names.length);
    expect(parsed.doc.alertNotificationTargets.map((t) => t.target)).toEqual([
      'github-actions',
    ]);
    for (const policy of parsed.doc.alertPolicies) {
      expect(policy.notificationTargets).toEqual(['health-job-failure']);
      expect(policy.conditions).toHaveLength(2);
      expect(policy.labels['tier']).toHaveLength(1);
    }
  });
});

describe('every objective', () => {
  // regression: zero-budget-opening-objectives
  test('with no error budget alerts directly on a violation: a page, or a ticket for tier 2', () => {
    for (const slo of ALL_SLOS.filter(
      (slo) => alertedObjective(slo).target === 1
    )) {
      const rule = ALL_RULES.find(
        (r) =>
          r.covers.includes(slo.name) &&
          r.name === `${slo.displayName ?? slo.name}: integrity violation`
      );
      expect(rule?.severity).toBe(tierOf(slo) <= 1 ? 'page' : 'ticket');
      expect(rule?.window).toBe('5m');
    }
  });

  test('is judged over a window of a week or two', () => {
    for (const slo of ALL_SLOS)
      expect(['7d', '14d']).toContain(slo.timeWindow.duration);
  });
});

describe('every alert rule', () => {
  test('carries an owner, severity, runbook, investigation command and the metrics it reads', () => {
    expect(ruleIssues(ALL_RULES)).toEqual([]);
    for (const rule of ALL_RULES) {
      expect(['page', 'ticket']).toContain(rule.severity);
      const [only, ...rest] = rule.covers;
      if (only !== undefined && rest.length === 0 && !isEvidenceWatch(rule))
        expect(rule.runbook).toBe(runbookFor(only));
      else expect(rule.runbook).toStartWith(ALERTS_SOURCE_PREFIX);
    }
  });

  test('pages only for a tier 0 or 1 objective, the evidence that judges them, the pipeline that measures them, or the CI that releases them', () => {
    const tiers = new Map(ALL_SLOS.map((slo) => [slo.name, tierOf(slo)]));
    for (const rule of ALL_RULES.filter(
      (r) => r.severity === 'page' && !isEvidenceWatch(r)
    )) {
      for (const slo of rule.covers)
        expect(tiers.get(slo) ?? 0).toBeLessThanOrEqual(1);
    }
  });

  test('has a stable identity of its own', () => {
    const keys = ALL_RULES.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(key).toMatch(/^[a-z0-9-]+$/);
  });
});

describe('the failure-count rules', () => {
  test('ticket and page on bad events for every objective that counts them', () => {
    const counted = ALL_SLOS.filter(
      (slo) => metricIndicatorOf(slo).failureCounts !== undefined
    );
    const rules = failureCountRules(ALL_DOCS);
    expect(rules).toHaveLength(counted.length * 2);
    expect(counted.map((s) => s.name)).toContain('the-app-serves-people');
    for (const rule of rules) {
      const counts = metricIndicatorOf(
        requiredValue(
          ALL_SLOS.find((s) => rule.covers.includes(s.name)),
          'its objective'
        )
      ).failureCounts;
      expect(rule.window).toBe(counts?.window ?? '');
    }
  });
});

describe('the budget-spent rules', () => {
  // regression: low-traffic-objectives-never-alert-on-drift
  test("judge every budgeted objective of people's events over its whole window, at any volume", () => {
    const budgeted = ALL_SLOS.filter(
      (slo) =>
        metricIndicatorOf(slo).evidence === 'people' &&
        alertedObjective(slo).target < 1
    );
    const rules = budgetSpentRules(ALL_DOCS);
    expect(rules.flatMap((r) => r.covers).sort()).toEqual(
      budgeted.map((s) => s.name).sort()
    );
    expect(rules.flatMap((r) => r.covers)).toContain('the-app-starts-quickly');
    expect(rules.flatMap((r) => r.covers)).not.toContain('no-change-is-lost');
    for (const rule of rules) {
      expect(rule.window).toBe('7d');
      expect(rule.severity).toBe('ticket');
    }
  });
});

describe('a rule that would mislead', () => {
  test('without an owner, runbook or command', () => {
    const issues = ruleIssues([
      { ...good, owner: '', runbook: ' ', investigate: '' },
    ]);
    expect(issues.some((i) => i.includes('has no owner'))).toBe(true);
    expect(issues.some((i) => i.includes('has no runbook'))).toBe(true);
    expect(issues.some((i) => i.includes('has no investigate'))).toBe(true);
  });

  test('with a command that is not bun obs', () => {
    expect(
      ruleIssues([{ ...good, investigate: 'open the dashboard' }])[0]
    ).toContain('must be a bun obs command');
  });

  test('that reads a metric nobody emits, or none', () => {
    expect(
      ruleIssues([{ ...good, metrics: ['http.server.hits'] }]).some((i) =>
        i.includes('reads http.server.hits, which no emitted metric produces')
      )
    ).toBe(true);
    expect(ruleIssues([{ ...good, metrics: [] }])[0]).toContain(
      'reads no metric'
    );
  });

  test('declared twice', () => {
    expect(
      ruleIssues([good, good]).some((i) => i.includes('is declared twice'))
    ).toBe(true);
  });
});

describe('crash detection and software factory alerting', () => {
  test('a single crash or screen download failure opens an error-investigated ticket at once', () => {
    for (const slo of [
      'the-app-does-not-crash',
      'screens-download-reliably',
      'saved-data-on-the-device-opens',
    ]) {
      const ticket = ALL_RULES.find(
        (rule) =>
          rule.covers.includes(slo) &&
          rule.severity === 'ticket' &&
          rule.name.includes('1 or more bad') &&
          rule.name.includes('(ticket)')
      );
      expect(ticket).toBeDefined();
      expect(ticket?.investigate).toContain('bun obs errors');
    }
  });
});
