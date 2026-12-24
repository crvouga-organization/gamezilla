import { relative } from 'node:path';
import { slashPath } from '@platform/os-shared/slash-path';
import { REPO_ROOT } from './health-paths';

export type Environment = {
  readonly production: boolean;
  readonly observability: boolean;
  readonly deployment: boolean;
};

export const ENVIRONMENT_NEEDS = [
  'production',
  'observability',
  'deployment',
] as const satisfies readonly (keyof Environment)[];

export type HostLimit = {
  readonly feature: string;
  readonly scenario?: string;
  readonly needs: keyof Environment;
  readonly why: string;
};

export const HOST_LIMITS: readonly HostLimit[] = [
  {
    feature: 'product/journeys/specs/critical-journeys.feature',
    needs: 'production',
    why: 'the critical journeys drive a real browser against the production web app',
  },
  {
    feature: 'product/billing/specs/payments.feature',
    scenario: 'People can pay for Plus in production',
    needs: 'production',
    why: 'only production takes real payments',
  },
  {
    feature: 'product/billing/specs/payments.feature',
    scenario: 'The rewarded ad player is ready in production',
    needs: 'production',
    why: 'only production has a registered video player and signed callbacks',
  },
  {
    feature: 'product/app-shell/specs/request-records.feature',
    needs: 'observability',
    why: 'with OBSERVABILITY_ENABLED=0 the environment keeps no request records',
  },
  {
    feature: 'product/app-shell/specs/serving-people.feature',
    scenario:
      'The app brings up what people saved without keeping them waiting',
    needs: 'observability',
    why: 'with OBSERVABILITY_ENABLED=0 the environment keeps no request records to measure',
  },
  {
    feature: 'product/profile/specs/finding-a-person.feature',
    needs: 'observability',
    why: 'with OBSERVABILITY_ENABLED=0 the environment keeps no trail of what happened to a person',
  },
  {
    feature: 'product/auth/specs/sign-in.feature',
    scenario: 'Google agrees to send people back after they sign in',
    needs: 'production',
    why: "only production's callback host (env-file hosts.auth) is registered with Google",
  },
  {
    feature: 'product/auth/specs/sign-in.feature',
    needs: 'deployment',
    why: "it reads the deployed environment's sign-in settings from its secret store",
  },
  {
    feature: 'product/billing/specs/payments.feature',
    needs: 'deployment',
    why: "it reads the deployed environment's billing mode from its secret store",
  },
  {
    feature: 'product/app-shell/specs/declared-environment.feature',
    needs: 'deployment',
    why: "it compares the deployed environment's infrastructure with what the team declared",
  },
  {
    feature: 'product/app-shell/specs/serving-people.feature',
    needs: 'deployment',
    why: "it checks the deployed environment's database and settings through its secret store",
  },
  {
    feature: 'product/app-shell/specs/stored-files.feature',
    needs: 'deployment',
    why: "it reads the deployed environment's bucket from its secret store",
  },
  {
    feature: 'product/app-shell/specs/reaching-the-app.feature',
    needs: 'deployment',
    why: "it checks the deployed environment's addresses and certificates",
  },
  {
    feature: 'product/app-shell/specs/connected-services.feature',
    needs: 'deployment',
    why: "it checks the deployed environment's credentials with each outside service",
  },
  {
    feature: 'product/app-shell/specs/data-copies.feature',
    needs: 'deployment',
    why: "it asks PlanetScale for the deployed environment's database backups",
  },
  {
    feature: 'product/spaces/specs/spaces.feature',
    needs: 'deployment',
    why: "it reads the deployed environment's Cloudflare account",
  },
  {
    feature: 'product/spaces/specs/live-updates.feature',
    needs: 'deployment',
    why: "it reads the deployed environment's synced configuration from its database",
  },
  {
    feature: 'product/friends/specs/friends-health.feature',
    needs: 'deployment',
    why: 'it signs in with the deployed synthetic monitor secret',
  },
  {
    feature: 'product/profile/specs/profile-health.feature',
    needs: 'deployment',
    why: 'it signs in with the deployed synthetic monitor secret',
  },
  {
    feature: 'product/observatory/specs/observatory-health.feature',
    needs: 'deployment',
    why: 'it signs in with the deployed synthetic monitor secret',
  },
  {
    feature: 'product/synthetic-population/specs/synthetic-population-health.feature',
    needs: 'deployment',
    why: 'it signs in with the deployed synthetic monitor secret',
  },
];

export const BROWSER_FREE_FEATURES: readonly string[] = [
  'product/billing/specs/payments.feature',
  'product/feedback/specs/receiving-bug-reports.feature',
  'product/friends/specs/friends-health.feature',
  'product/observatory/specs/observatory-health.feature',
  'product/profile/specs/finding-a-person.feature',
  'product/profile/specs/profile-health.feature',
  'product/app-shell/specs/connected-services.feature',
  'product/app-shell/specs/data-copies.feature',
  'product/app-shell/specs/declared-environment.feature',
  'product/app-shell/specs/request-records.feature',
  'product/app-shell/specs/serving-people.feature',
  'product/app-shell/specs/stored-files.feature',
  'product/synthetic-population/specs/synthetic-population-health.feature',
];

export type HealthLanes = {
  readonly browser: readonly string[];
  readonly browserFree: readonly string[];
};

export function healthLanes(features: readonly string[]): HealthLanes {
  const free = (path: string) =>
    BROWSER_FREE_FEATURES.includes(slashPath(relative(REPO_ROOT, path)));
  return {
    browser: features.filter((path) => !free(path)),
    browserFree: features.filter(free),
  };
}

export function hostSkips(
  env: Environment,
  featureUri: string
): { readonly wholeFeature: boolean; readonly scenarios: readonly string[] } {
  const limits = HOST_LIMITS.filter(
    (limit) => limit.feature === featureUri && !env[limit.needs]
  );
  return {
    wholeFeature: limits.some((limit) => limit.scenario === undefined),
    scenarios: limits.flatMap((limit) =>
      limit.scenario === undefined ? [] : [limit.scenario]
    ),
  };
}
