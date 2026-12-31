import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { CreateAuthAppDeps } from './create-auth-app-types';
import type { PasskeyRelyingParty } from './passkey-relying-party';
import { fromTrustedOrigin } from './trusted-request';

const BODY_MAX_BYTES = 16_384;

const loadPasskeys = () => import('./passkey-auth');

export function createPasskeyAuthApp(
  deps: CreateAuthAppDeps,
  party: PasskeyRelyingParty
): Hono {
  return new Hono()
    .use('*', bodyLimit({ maxSize: BODY_MAX_BYTES }))
    .use('*', async (c, next) => {
      if (fromTrustedOrigin(c, deps)) return await next();
      return c.json({ error: 'untrusted_origin' }, 400);
    })
    .post('/options', async (c) =>
      (await loadPasskeys()).handleOptions(c, deps, party)
    )
    .post('/register', async (c) =>
      (await loadPasskeys()).handleRegister(c, deps, party)
    )
    .post('/sign-in', async (c) =>
      (await loadPasskeys()).handleSignIn(c, deps, party)
    )
    .post('/recovery-code', async (c) =>
      (await loadPasskeys()).handleRenewCode(c, deps, party)
    );
}
