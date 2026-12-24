import { expect, test } from 'bun:test';
import { createAuthProvider } from '@product/app-root-shared/auth-provider';
import {
  buildAuthTrustedOrigins,
  isTrustedCallbackUrl,
} from '@platform/sign-in-inhouse-shared/trusted-origins';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { RecordSecretStore } from '@platform/secret-store-shared/record-secret-store';

// regression: dev-apex-oauth-callback-rejected
test('auth composition trusts both configured web hosts, without trusting other environments', async () => {
  const captured = new Error('provider configuration captured');
  await expect(
    createAuthProvider({
      module: {
        provider: 'configuration-probe',
        create: async (env) => {
          const trusted = buildAuthTrustedOrigins({
            apiBaseURL: env.apiOrigin,
            clientWebOrigins: env.clientOrigins,
            clientSchemes: env.clientSchemes,
          });
          expect(
            isTrustedCallbackUrl(
              'https://dev.example.test/sso-callback',
              trusted
            )
          ).toBe(true);
          expect(
            isTrustedCallbackUrl(
              'https://www-dev.example.test/sso-callback',
              trusted
            )
          ).toBe(true);
          expect(
            isTrustedCallbackUrl(
              'https://attacker.example.test/sso-callback',
              trusted
            )
          ).toBe(false);
          throw captured;
        },
      },
      secretStore: new RecordSecretStore({
        WEB_CLIENT_ORIGIN: 'https://www-dev.example.test',
        WEB_CLIENT_APEX_ORIGIN: 'https://dev.example.test',
      }),
      apiUrlOverride: 'https://api-dev.example.test',
      protection: 'standard',
      clock: createHarnessClock({ startMs: 0 }).clock,
      createId: () => 'unused',
      http: {
        fetch: async () => {
          throw new Error('unexpected HTTP');
        },
      },
      onUserChanged: async () => async () => {},
      onProviderTokenReleased: async () => {},
    })
  ).rejects.toBe(captured);
});
