import { expect, test } from 'bun:test';
import {
  ALLOW_GOVERNANCE_LABEL,
  agentPrSizeAdvisory,
  agentScopeViolations,
  DEFAULT_PR_SIZE_BUDGET,
  parseLabelList,
} from './verify-agent-pr-scope';

test('human authors fail closed when a watched governance file has no text', () => {
  const violations = agentScopeViolations({
    actor: 'crvouga',
    labels: ['agent-generated'],
    changedPaths: ['.github/workflows/verify-pr.yml', 'bun.lock'],
  });
  expect(violations.length).toBeGreaterThan(0);
  expect(violations[0]).toContain('crvouga');
  expect(violations.join('\n')).toContain('.github/workflows/verify-pr.yml');
});

test('replacing verify:ci with exit 0 fails for a person and a bot', () => {
  const text = 'run: exit 0\n# turbo-ci-run.ts verify:ci\n';
  for (const actor of ['crvouga', 'copilot-swe-agent[bot]']) {
    const violations = agentScopeViolations({
      actor,
      labels: [ALLOW_GOVERNANCE_LABEL],
      changedPaths: ['.github/workflows/verify-pr.yml'],
      files: { '.github/workflows/verify-pr.yml': text },
    });
    expect(violations.length, actor).toBeGreaterThan(0);
    expect(violations.join('\n'), actor).toContain('turbo-ci-run.ts verify:ci');
    expect(violations.join('\n'), actor).toContain(ALLOW_GOVERNANCE_LABEL);
  }
});

test('product edits and unwatched governance files stay eligible', () => {
  expect(
    agentScopeViolations({
      actor: 'contributor',
      labels: ['agentic-workflow'],
      changedPaths: [
        'product/play/chess-client/src/board.ts',
        'product/app-shell/specs/settings.feature',
      ],
    })
  ).toEqual([]);
  expect(
    agentScopeViolations({
      actor: 'github-actions[bot]',
      labels: [ALLOW_GOVERNANCE_LABEL],
      changedPaths: [
        'oxlint.config.mts',
        'platform/build/workspace-cli-harness/scripts/p10-rules.ts',
      ],
    })
  ).toEqual([]);
});

test('a deleted deploy workflow fails closed for every author', () => {
  const violations = agentScopeViolations({
    actor: 'github-actions[bot]',
    labels: ['agent-generated'],
    changedPaths: ['.github/workflows/deploy.yml', 'bun.lock'],
  });
  expect(violations).toHaveLength(1);
  expect(violations[0]).toContain('.github/workflows/deploy.yml');
  expect(violations[0]).not.toContain('bun.lock');
});

test('allows Tier 2 review-protected paths through verify:end for independent cross-vendor review in factory-scope', () => {
  const tier2 = [
    'apps/stack/wrangler.toml',
    'product/auth/auth-server/src/session.ts',
    'product/billing/billing-server/src/checkout.ts',
    'product/infrastructure/infra-observability-server/src/slo-alerts.ts',
    'product/permissions/permissions-server/src/policy.ts',
    'package.json',
    'platform/sign-in/sign-in-inhouse-server/src/token.ts',
    'platform/payments/payments-stripe-server/src/webhook.ts',
    'platform/spec-languages/openslo-shared/src/parse.ts',
    'platform/policy/policy-shared/src/rules.ts',
    'product/app-shell/specs/request-success.openslo.yaml',
  ];
  expect(
    agentScopeViolations({
      actor: 'github-actions[bot]',
      labels: ['agent-generated'],
      changedPaths: tier2,
    })
  ).toEqual([]);
});

test('parseLabelList accepts JSON arrays and comma-separated labels', () => {
  expect(parseLabelList('["a","b"]')).toEqual(['a', 'b']);
  expect(parseLabelList('a, b')).toEqual(['a', 'b']);
  expect(parseLabelList(undefined)).toEqual([]);
});

test('agentPrSizeAdvisory stays silent inside budget and flags oversized file or line counts', () => {
  expect(
    agentPrSizeAdvisory({
      changedFiles: DEFAULT_PR_SIZE_BUDGET.maxFiles,
      additions: 1_000,
      deletions: 500,
    })
  ).toEqual([]);

  const manyFiles = agentPrSizeAdvisory({
    changedFiles: DEFAULT_PR_SIZE_BUDGET.maxFiles + 1,
    additions: 100,
    deletions: 50,
  });
  expect(manyFiles).toHaveLength(1);
  expect(manyFiles[0]).toContain('41 files');

  const manyLines = agentPrSizeAdvisory({
    changedFiles: 5,
    additions: 1_200,
    deletions: 400,
  });
  expect(manyLines).toHaveLength(1);
  expect(manyLines[0]).toContain('1600 lines');
});
