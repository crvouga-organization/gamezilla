import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { CreateAuthAppDeps } from './create-auth-app-types';
import {
  handleOptions,
  handleRegister,
  handleRenewCode,
  handleSignIn,
} from './passkey-auth';
import type { PasskeyRelyingParty } from './passkey-relying-party';
import { fromTrustedOrigin } from './trusted-request';

const BODY_MAX_BYTES = 16_384;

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
    .post('/options', (c) => handleOptions(c, deps, party))
    .post('/register', (c) => handleRegister(c, deps, party))
    .post('/sign-in', (c) => handleSignIn(c, deps, party))
    .post('/recovery-code', (c) => handleRenewCode(c, deps, party));
}
