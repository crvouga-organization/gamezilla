import { createAuthApp } from '@platform/sign-in-inhouse-server/create-auth-app';
import type { CreateAuthAppDeps } from '@platform/sign-in-inhouse-server/create-auth-app-types';
import { IdentityLinker } from '@platform/sign-in-inhouse-server/identity-linker';
import { IdentityRepository } from '@platform/sign-in-inhouse-server/identity-repository';
import { appleEndpointsFor } from '@platform/sign-in-inhouse-server/inhouse-auth-config';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import type { Fabric } from './email-link-fixture';
import { emailLinkFixture } from './email-link-fixture';

const APPLE = 'https://apple.example';
const CLIENT_ID = 'com.example.app';
const DANA = 'dana-at-apple';

export const APPLIED = { ok: true, result: 'applied' };

async function danaSignsIn(deps: CreateAuthAppDeps): Promise<void> {
  await deps.getSql().transaction((tx) =>
    new IdentityLinker(tx, deps).signIn(
      {
        provider: 'apple',
        providerUserId: DANA,
        email: 'hidden@privaterelay.example',
        emailVerified: true,
        isPrivateEmail: true,
        name: null,
        picture: null,
        accessToken: null,
        refreshToken: null,
      },
      null
    )
  );
}

async function openApple(deps: CreateAuthAppDeps) {
  const { privateKey, publicKey } = await generateKeyPair('ES256', {
    extractable: true,
  });
  const key = { ...(await exportJWK(publicKey)), kid: 'apple-1', alg: 'ES256' };
  const app = createAuthApp({
    ...deps,
    http: { fetch: () => Promise.resolve(Response.json({ keys: [key] })) },
    providers: {
      apple: {
        clientId: CLIENT_ID,
        teamId: 'TEAM',
        keyId: 'apple-1',
        privateJwk: await exportJWK(privateKey),
        endpoints: appleEndpointsFor(APPLE),
        issuer: APPLE,
      },
    },
  });
  return async (jti: string, events: object): Promise<unknown> => {
    const payload = await new SignJWT({ events: JSON.stringify(events) })
      .setProtectedHeader({ alg: 'ES256', kid: 'apple-1' })
      .setIssuer(APPLE)
      .setAudience(CLIENT_ID)
      .setIssuedAt(Math.floor(deps.clock.now() / 1000))
      .setJti(jti)
      .sign(privateKey);
    const answer = await app.request(
      'https://auth.example/auth/apple/notifications',
      { method: 'POST', body: JSON.stringify({ payload }) }
    );
    return await answer.json();
  };
}

export async function danaAtApple(
  fabric: Fabric,
  onUserChanged: CreateAuthAppDeps['onUserChanged'] = undefined
) {
  const { clock, db, deps } = await emailLinkFixture({
    fabric,
    ...(onUserChanged === undefined ? {} : { onUserChanged }),
  });
  const tell = await openApple(deps);
  await danaSignsIn(deps);
  const identities = new IdentityRepository(db, deps.clock, deps.createId);
  return {
    clock,
    db,
    [Symbol.asyncDispose]: () => db.disconnect(),
    arrives: (jti: string, event: object): Promise<unknown> =>
      tell(jti, { sub: DANA, ...event }),
    method: () => identities.find('apple', DANA),
  };
}
