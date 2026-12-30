import type { Probe } from './import-boundary-layer-probes';

export const POLICY_PROBES: readonly Probe[] = [
  {
    path: 'product/probe/zz-client/src/screen.tsx',
    source: "import Stripe from 'stripe';",
    message:
      'Product code knows billing only through the @platform/payments-shared',
  },
  {
    path: 'platform/payments/payments-shared/src/port.ts',
    source:
      "export { STRIPE_PROVIDER } from '@platform/payments-stripe-server/stripe-provider';",
    message:
      'Product code knows billing only through the @platform/payments-shared',
  },
  {
    path: 'product/probe/zz-server/src/port-route.ts',
    source:
      "import type { SubscriptionProviders } from '@platform/payments-shared/subscription';",
    message: null,
  },
  {
    path: 'product/probe/zz-harness/src/provider-driver.ts',
    source:
      "import { createStripeClient } from '@platform/payments-stripe-server/stripe-client';",
    message: null,
  },
  {
    path: 'apps/api/src/product-server.ts',
    source:
      "import { createPaddleSubscriptionBillingFromSecretStore } from '@platform/payments-paddle-shared/paddle-subscription';",
    message: null,
  },
  {
    path: 'product/probe/zz-client/src/gate.tsx',
    source:
      "import { useIsSignedIn } from '@product/auth-client/access-facts';",
    message: 'reads sign-in state. Gate with useCan',
  },
  {
    path: 'product/permissions/permissions-client/src/facts.ts',
    source:
      "import { useIsSignedIn } from '@product/auth-client/access-facts';",
    message: null,
  },
  {
    path: 'product/probe/zz-client/src/plan.ts',
    source: "import { ROLE } from '@product/permissions-shared/access-model';",
    message: 'Roles, plans and access facts are private to',
  },
  {
    path: 'product/probe/zz-client/tests/plan.test.ts',
    source: "import { ROLE } from '@product/permissions-shared/access-model';",
    message: null,
  },
  {
    path: 'product/app-shell/app-root-server/src/create-server.ts',
    source:
      "import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/access-model';",
    message: null,
  },
  {
    path: 'product/probe/zz-shared/src/act-mutation.ts',
    source: 'export const guest = (env: { isAnon: boolean }) => env.isAnon;',
    message: 'Sign-in state and subscription are read only by auth, billing',
  },
  {
    path: 'product/probe/zz-client/src/banner.tsx',
    source: 'export const show = (signedIn: boolean) => !signedIn;',
    message: 'Sign-in state and subscription are read only by auth, billing',
  },
  {
    path: 'product/probe/zz-client/src/member-query.ts',
    source:
      'export const q = `\n  SELECT status\n  FROM billing_subscriptions\n`;',
    message: 'Sign-in state and subscription are read only by auth, billing',
  },
  {
    path: 'product/auth/auth-client/src/session.ts',
    source: 'export const guest = (env: { isAnon: boolean }) => env.isAnon;',
    message: null,
  },
  {
    path: 'product/probe/zz-client/src/actor.ts',
    source: 'export const who = (env: { actorId: string }) => env.actorId;',
    message: null,
  },
  {
    path: 'product/probe/zz-client/src/sign-in.tsx',
    source:
      "import { createInhouseAuthClient } from '@platform/sign-in-inhouse-client/create-inhouse-auth-client';",
    message: 'Product code knows auth only through the',
  },
  {
    path: 'product/probe/zz-server/src/me-route.ts',
    source: "import { clerkClient } from '@clerk/backend';",
    message: 'Product code knows auth only through the',
  },
  {
    path: 'product/probe/zz-server/src/admin.ts',
    source: "const admin = await import('firebase-admin/auth');",
    message: 'Product code knows auth only through the',
  },
  {
    path: 'platform/sign-in/sign-in-shared/src/port.ts',
    source:
      "export { INHOUSE_AUTH_PROVIDER } from '@platform/sign-in-inhouse-server/inhouse-auth-provider';",
    message: 'Product code knows auth only through the',
  },
  {
    path: 'product/probe/zz-server/src/me-port-route.ts',
    source:
      "import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';",
    message: null,
  },
  {
    path: 'product/app-shell/app-shell-server/src/app-auth-provider.ts',
    source:
      "import { INHOUSE_AUTH_PROVIDER } from '@platform/sign-in-inhouse-server/inhouse-auth-provider';",
    message: null,
  },
  {
    path: 'product/probe/zz-harness/src/idp-driver.ts',
    source:
      "import { IdpRepository } from '@platform/sign-in-inhouse-server/idp-repository';",
    message: null,
  },
  {
    path: 'platform/probe/zz/tests/unpinned.test.ts',
    source: 'fc.assert(fc.property(fc.nat(), (n) => n >= 0));',
    message: 'Run properties through assertProperty',
  },
  {
    path: 'platform/probe/zz/tests/sampled.test.ts',
    source: 'const [x] = fc.sample(fc.nat(), 1);',
    message: 'Run properties through assertProperty',
  },
  {
    path: 'platform/probe/zz/tests/pinned.test.ts',
    source: "assertProperty('n', fc.property(fc.nat(), (n) => n >= 0));",
    message: null,
  },
  {
    path: 'platform/testing/property-shared/src/zz.ts',
    source: 'fc.assert(property, params);',
    message: null,
  },
  {
    path: 'platform/probe/zz/tests/aliased.test.ts',
    source: "import { assert as run } from 'fast-check';",
    message: 'importing fast-check',
  },
  {
    path: 'platform/probe/zz/tests/arbitraries.test.ts',
    source: "import { type Arbitrary } from 'fast-check';",
    message: null,
  },
  {
    path: 'platform/probe/zz/tests/mock.test.ts',
    source: "mock.module('./service', () => ({}));",
    message: 'Module mocks bypass application code',
  },
  {
    path: 'platform/probe/zz/tests/noop.test.ts',
    source: 'setHotAssertsEnabled(false);',
    message: 'Tests must keep runtime assertions enabled',
  },
  {
    path: 'platform/probe/zz/tests/skip.test.ts',
    source: "test.skip('x', () => {});",
    message: 'Skipped tests are banned',
  },
  {
    path: 'platform/probe/zz/tests/todo.test.ts',
    source: "it.todo('x');",
    message: 'Skipped tests are banned',
  },
  {
    path: 'platform/probe/zz/tests/conditional.test.ts',
    source: "describe.if(ok)('x', () => {});",
    message: 'Skipped tests are banned',
  },
  {
    path: 'platform/probe/zz/tests/only.test.ts',
    source: "test.only('x', () => {});",
    message: 'Focused tests are banned',
  },
  {
    path: 'platform/probe/zz/tests/failing.test.ts',
    source: "test.failing('x', () => {});",
    message: 'Expected-failure tests are banned',
  },
  {
    path: 'platform/probe/zz/tests/plain.test.ts',
    source: "test('x', () => {});",
    message: null,
  },
  {
    path: 'product/probe/zz/src/monotonic-default.ts',
    source: 'const clock = monotonicClock;',
    message: 'monotonicClock only in tests',
  },
  {
    path: 'platform/probe/zz/tests/virtual.test.ts',
    source: 'harness.timers.setTimeout(done, 30);',
    message: null,
  },
  {
    path: 'platform/probe/zz/tests/broker.contract.test.ts',
    source: 'const clock = wallClock;',
    message: null,
  },
];
