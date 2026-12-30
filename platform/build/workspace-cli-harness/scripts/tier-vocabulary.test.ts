import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const REPO_ROOT = join(import.meta.dirname, '../../../..');

const oldNames = [
  /(?:billing|payment)[ _-]?(?:tier|membership|plans?\b)/i,
  /(?<!content[-_ ]?)subscription[ _-]?(?:tier|membership|plans?\b)/i,
  /(?:free|paid|premium)[ _-]?(?:tier|access)\b/i,
  /\b(?:hasPaidAccess|PlanRole|resolvePlanRole|isPlus|isPremium)\b/,
  /(?:membership|plus|supporter)[ _-]?(?:offer|badge|benefits?|rules?|tier|plan|credit)/i,
  /\bplan:(?:free|paid|guest)\b/,
  /\b(?:member benefits?|member perks?|membership benefits?)\b/i,
];

function competingName(path: string, text: string) {
  let source =
    /permissions-shared\/(src\/parse-permission-policy|tests\/injected-access.test)\.ts$/.test(
      path
    )
      ? text.replace(/'plan:(?:free|paid|guest)'/g, '')
      : text;
  if (path.endsWith('/scenario-catalog-harness/retired.json')) {
    source = source.replace(/"retired": "[^"]+"/g, '');
  }
  if (path.endsWith('/durable-billing-ids.ts')) {
    source = source.replace(
      /'(?:membership|billing-membership-(?:discovery|recheck|shown)|(?:billing-close-deleted|close)-membership|billing\.plus-welcome\/(?:seen|value))'/g,
      ''
    );
  }
  if (
    /\/(?:billing-summary-state|billing-callback-route)\.test\.ts$/.test(path)
  ) {
    source = source.replace(
      /(?:kind: 'membership', )?membership: subscription/g,
      ''
    );
  }
  if (/^(?:product\/billing|platform\/payments)\//.test(path)) {
    const match =
      /[Mm]embership|MEMBERSHIP|\b(?:Plus|Supporter|Premium)\b/.exec(
        path + '\n' + source
      );
    if (match) return match[0];
  }
  const input = `${path}\n${source}`;
  for (const name of oldNames) {
    const match = name.exec(input);
    if (match) return match[0];
  }
  return undefined;
}

test('billing and feature access share the subscription, entitlement and offer vocabulary', () => {
  const paths = execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      'apps',
      'product',
      'platform',
      'docs',
      ':!docs/audits/bdd/evidence',
      ':!docs/competitive-intelligence',
      ':!product/developer-tools/competitive-intelligence-harness',
      ':!platform/build/workspace-cli-harness/scripts/tier-vocabulary.test.ts',
    ],
    { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }
  );
  const violations: string[] = [];
  for (const path of paths.split('\0')) {
    if (!/\.(?:tsx?|json|feature|dmn|ya?ml|md|tla|cfg)$/.test(path)) continue;
    const file = join(REPO_ROOT, path);
    if (!existsSync(file)) continue;
    const name = competingName(path, readFileSync(file, 'utf8'));
    if (name) violations.push(`${path} uses ${name}`);
  }
  expect(violations).toEqual([]);
}, 30_000);

test('the vocabulary check covers filenames and identifiers without flagging space membership or invoices', () => {
  expect(competingName('billing-tier.ts', '')).toBe('billing-tier');
  expect(competingName('profile.ts', 'showMembershipBadge')).toBeDefined();
  expect(competingName('billing.feature', 'paid access')).toBeDefined();
  const retired =
    'product/developer-tools/scenario-catalog-harness/retired.json';
  expect(
    competingName(retired, '"retired": "regression old-paid-access"')
  ).toBeUndefined();
  expect(competingName(retired, '"evidence": "paid access"')).toBeDefined();
  expect(competingName('product/billing/view.ts', 'membership')).toBeDefined();
  expect(competingName('platform/payments/test.ts', 'Plus')).toBeDefined();
  expect(
    competingName('product/billing/view.ts', 'period plus grace')
  ).toBeUndefined();
  expect(
    competingName('puzzles.ts', 'contentSubscriptionPlan')
  ).toBeUndefined();
  expect(competingName('space-membership.ts', 'paid invoice')).toBeUndefined();
});

describe('§22.11 no tier coupling outside policy/ and billing/', () => {
  test('the Grit rules are registered with the same allowlist', () => {
    const biome = readFileSync(join(REPO_ROOT, 'biome.json'), 'utf8');
    for (const plugin of [
      'no-tier-vocabulary.grit',
      'no-tier-vocabulary-string.grit',
      'no-tier-words-puzzle.grit',
    ]) {
      expect(biome).toContain(
        `./platform/build/workspace-cli-harness/biome-plugins/${plugin}`
      );
    }
    for (const path of [
      'product/permissions/permissions-shared/src',
      'product/permissions/permissions-client/src',
      'product/permissions/permissions-server/src',
      'platform/policy/policy-shared/src',
      'product/billing/billing-shared/src',
      'product/billing/billing-client/src',
      'product/billing/billing-server/src',
    ]) {
      expect(biome).toContain(`"!**/${path}/**"`);
    }
  });

  test('sign-in state and access internals have their own rules', () => {
    const biome = readFileSync(join(REPO_ROOT, 'biome.json'), 'utf8');
    for (const plugin of [
      'import-access-facts.grit',
      'import-access-model.grit',
      'no-access-state-vocabulary.grit',
    ]) {
      expect(biome).toContain(
        `./platform/build/workspace-cli-harness/biome-plugins/${plugin}`
      );
    }
  });
});
