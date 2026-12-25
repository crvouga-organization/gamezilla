import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFeature } from '@platform/gherkin-shared/parse';
import { HOST_LIMITS, hostSkips } from '../../scripts/health-hosts';
import { PRODUCTION, REPO_ROOT, STANDARD } from './health-fixtures';

export function runHostLimitTests(): void {
  describe('health host limits', () => {
    defineSkipTests();
    defineLimitTests();
  });
}

function defineSkipTests(): void {
  test('a production environment runs every scenario', () => {
    for (const limit of HOST_LIMITS) {
      expect(hostSkips(PRODUCTION, limit.feature)).toEqual({
        wholeFeature: false,
        scenarios: [],
      });
    }
  });

  test('critical journeys and live payments run only in production', () => {
    expect(
      hostSkips(STANDARD, 'product/journeys/specs/critical-journeys.feature')
        .wholeFeature
    ).toBe(true);
    expect(
      hostSkips(STANDARD, 'product/billing/specs/payments.feature')
    ).toEqual({
      wholeFeature: false,
      scenarios: [
        'People can pay for Plus in production',
        'The rewarded ad player is ready in production',
      ],
    });
    expect(hostSkips(STANDARD, 'product/spaces/specs/spaces.feature')).toEqual({
      wholeFeature: false,
      scenarios: [],
    });
  });

  test('every environment proves its sign-ins return home; only production asks Google', () => {
    expect(hostSkips(STANDARD, 'product/auth/specs/sign-in.feature')).toEqual({
      wholeFeature: false,
      scenarios: ['Google agrees to send people back after they sign in'],
    });
    expect(hostSkips(PRODUCTION, 'product/auth/specs/sign-in.feature')).toEqual(
      {
        wholeFeature: false,
        scenarios: [],
      }
    );
  });
}

function defineLimitTests(): void {
  test('request-record scenarios follow the environment', () => {
    expect(
      hostSkips(
        { ...PRODUCTION, observability: false },
        'product/app-shell/specs/request-records.feature'
      ).wholeFeature
    ).toBe(true);
    expect(
      hostSkips(
        { ...PRODUCTION, observability: false },
        'product/profile/specs/finding-a-person.feature'
      ).wholeFeature
    ).toBe(true);
  });

  test('every limit names a feature and scenario that exist', () => {
    for (const limit of HOST_LIMITS) {
      const source = readFileSync(join(REPO_ROOT, limit.feature), 'utf8');
      const names = parseFeature(source, limit.feature).scenarios.map(
        (s) => s.name
      );
      expect(names.length).toBeGreaterThan(0);
      if (limit.scenario !== undefined) expect(names).toContain(limit.scenario);
    }
  });
}
