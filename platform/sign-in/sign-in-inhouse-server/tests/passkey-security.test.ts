import { describe, expect, test } from 'bun:test';
import { createAuthApp } from '@platform/sign-in-inhouse-server/create-auth-app';
import { fieldOf } from '@platform/sign-in-inhouse-server/json-record';
import type { PasskeyMischief } from '@platform/sign-in-inhouse-server/passkey-keychain-emulator';
import { lastKept } from '@platform/sign-in-inhouse-server/passkey-keychain-emulator';
import { AUTH_PASSKEY_CHALLENGE_TTL_MS } from '@platform/sign-in-inhouse-shared/auth-constants';
import sql from '@platform/sql-shared/sql';
import { APP_ORIGIN, FABRICS } from './email-link-fixture';
import { bearer, passkeyFixture, RP_ID } from './passkey-fixture';

const REFUSED = 'passkey_refused';
const EXPIRED = 'expired';

const FORGERIES: readonly (readonly [string, PasskeyMischief])[] = [
  ['made for another site', { origin: 'https://evil.example' }],
  ['made for the plain-text site', { origin: 'http://app.example' }],
  ['made for a sibling host', { origin: 'https://x.app.example' }],
  ['made for another port', { origin: 'https://app.example:8443' }],
  ['made for an app scheme', { origin: 'myapp://app.example' }],
  ['made inside another site', { crossOrigin: true }],
  ['made for another relying party', { rpId: 'evil.example' }],
  ['made for the parent domain', { rpId: 'example' }],
  ['made without unlocking the device', { verified: false }],
];

describe.each(FABRICS)('a passkey (%s)', (fabric) => {
  test('opens a new account and returns to it from another device', async () => {
    await using it = await passkeyFixture({ fabric });
    const keychain = it.newKeychain();
    const made = await it.register(keychain, {
      purpose: 'create',
      name: 'BraveOtter',
    });
    expect(made.status).toBe(200);
    expect(made.recoveryCode).toMatch(
      /^([0-9A-HJKMNP-TV-Z]{5}-){4}[0-9A-HJKMNP-TV-Z]{5}$/
    );
    expect(lastKept(keychain).label).toBe('BraveOtter');
    const back = await it.signIn(keychain);
    expect(back).toMatchObject({ status: 200, userId: made.userId });
    expect(fieldOf(back.body, 'recoveryCode')).toBeUndefined();
    expect(await it.sessionStatus(back.token)).toBe(200);
    expect(await it.count('idp_users')).toBe(1);
  });

  test('is refused the second time it is sent', async () => {
    await using it = await passkeyFixture({ fabric });
    const keychain = it.newKeychain();
    await it.register(keychain);
    const passkey = keychain.prove(
      await it.ask({ purpose: 'sign-in' }),
      APP_ORIGIN
    );
    expect((await it.send('passkey/sign-in', { passkey })).status).toBe(200);
    expect(await it.send('passkey/sign-in', { passkey })).toMatchObject({
      status: 401,
      error: EXPIRED,
    });
    expect(await it.count('idp_sessions')).toBe(2);
  });

  test('sent twice at once signs in once', async () => {
    await using it = await passkeyFixture({ fabric });
    const keychain = it.newKeychain();
    await it.register(keychain);
    const passkey = keychain.prove(
      await it.ask({ purpose: 'sign-in' }),
      APP_ORIGIN
    );
    const answers = await Promise.all([
      it.send('passkey/sign-in', { passkey }),
      it.send('passkey/sign-in', { passkey }),
    ]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 401]);
    expect(await it.count('idp_sessions')).toBe(2);
  });
});

describe.each(FABRICS)('a passkey and its account (%s)', (fabric) => {
  test('cannot be registered to a second account', async () => {
    await using it = await passkeyFixture({ fabric });
    const victim = it.newKeychain();
    const { userId } = await it.register(victim);
    const attacker = it.newKeychain();
    const stolenId = { ...lastKept(victim) };
    const answer = await it.register(attacker, undefined, undefined, {
      keptAs: { ...stolenId, privateKey: Buffer.alloc(32, 7) },
    });
    expect(answer).toMatchObject({
      status: 409,
      error: 'identity_already_linked',
      token: '',
    });
    expect(await it.count('idp_users')).toBe(1);
    expect(await it.count('idp_passkeys')).toBe(1);
    expect(await it.signIn(victim)).toMatchObject({ status: 200, userId });
  });

  test('connects to a signed-in account and shuts out the session it replaced', async () => {
    await using it = await passkeyFixture({ fabric });
    const email = await it.signInWithEmail('dana@example.com');
    const keychain = it.newKeychain();
    const connected = await it.register(
      keychain,
      { purpose: 'connect' },
      bearer(email.token)
    );
    expect(connected).toMatchObject({ status: 200, userId: email.user.id });
    expect(await it.sessionStatus(email.token)).toBe(401);
    expect(await it.sessionStatus(connected.token)).toBe(200);
    expect(await it.signIn(keychain)).toMatchObject({
      status: 200,
      userId: email.user.id,
    });
  });
});

describe('a sign-in is refused when the passkey', () => {
  test.each(FORGERIES)('was %s', async (_what, mischief) => {
    await using it = await passkeyFixture();
    const keychain = it.newKeychain();
    const { userId } = await it.register(keychain);
    expect(await it.signIn(keychain, mischief)).toMatchObject({
      status: 401,
      error: REFUSED,
    });
    expect(await it.count('idp_sessions')).toBe(1);
    expect(await it.signIn(keychain)).toMatchObject({ status: 200, userId });
  });

  test('answers a challenge nobody asked', async () => {
    await using it = await passkeyFixture();
    const keychain = it.newKeychain();
    await it.register(keychain);
    expect(
      await it.signIn(keychain, { challenge: 'AAAAAAAAAAAAAAAAAAAAAA' })
    ).toMatchObject({ status: 401, error: EXPIRED });
  });

  test('has a challenge swapped in after it was signed', async () => {
    await using it = await passkeyFixture();
    const keychain = it.newKeychain();
    await it.register(keychain);
    const first = keychain.prove(
      await it.ask({ purpose: 'sign-in' }),
      APP_ORIGIN
    );
    const second = keychain.prove(
      await it.ask({ purpose: 'sign-in' }),
      APP_ORIGIN
    );
    expect(
      await it.send('passkey/sign-in', {
        passkey: { ...first, clientDataJSON: second.clientDataJSON },
      })
    ).toMatchObject({ status: 401, error: REFUSED });
  });
});

describe('a sign-in is also refused when the passkey', () => {
  test('answers after the challenge lapsed', async () => {
    await using it = await passkeyFixture();
    const keychain = it.newKeychain();
    await it.register(keychain);
    const live = await it.ask({ purpose: 'sign-in' });
    it.clock.advance(AUTH_PASSKEY_CHALLENGE_TTL_MS - 1);
    expect(
      (
        await it.send('passkey/sign-in', {
          passkey: keychain.prove(live, APP_ORIGIN),
        })
      ).status
    ).toBe(200);
    const lapsed = await it.ask({ purpose: 'sign-in' });
    it.clock.advance(AUTH_PASSKEY_CHALLENGE_TTL_MS);
    expect(
      await it.send('passkey/sign-in', {
        passkey: keychain.prove(lapsed, APP_ORIGIN),
      })
    ).toMatchObject({ status: 401, error: EXPIRED });
  });

  test("names another account's passkey", async () => {
    await using it = await passkeyFixture();
    const victim = it.newKeychain();
    const attacker = it.newKeychain();
    await it.register(victim);
    await it.register(attacker);
    const mine = attacker.prove(
      await it.ask({ purpose: 'sign-in' }),
      APP_ORIGIN
    );
    expect(
      await it.send('passkey/sign-in', {
        passkey: { ...mine, id: lastKept(victim).id },
      })
    ).toMatchObject({ status: 401, error: REFUSED });
  });

  test("claims another account's name for the person", async () => {
    await using it = await passkeyFixture();
    const victim = it.newKeychain();
    const attacker = it.newKeychain();
    await it.register(victim);
    await it.register(attacker);
    const mine = attacker.prove(
      await it.ask({ purpose: 'sign-in' }),
      APP_ORIGIN
    );
    for (const userHandle of [lastKept(victim).userHandle, null])
      expect(
        await it.send('passkey/sign-in', { passkey: { ...mine, userHandle } })
      ).toMatchObject({ status: 401 });
    expect(await it.count('idp_sessions')).toBe(2);
  });
});

describe('a sign-in is refused as well when the passkey', () => {
  test('is a copy whose count went backwards', async () => {
    await using it = await passkeyFixture({ counts: true });
    const keychain = it.newKeychain();
    await it.register(keychain);
    expect((await it.signIn(keychain)).status).toBe(200);
    for (const signCount of [0, 1, 2])
      expect(await it.signIn(keychain, { signCount })).toMatchObject({
        status: 401,
        error: REFUSED,
      });
    expect((await it.signIn(keychain, { signCount: 9 })).status).toBe(200);
  });

  test('was never registered', async () => {
    await using it = await passkeyFixture();
    const keychain = it.newKeychain();
    keychain.attest(await it.ask({ purpose: 'create' }), APP_ORIGIN);
    expect(await it.signIn(keychain)).toMatchObject({
      status: 401,
      error: 'unknown_passkey',
    });
  });

  test('is not a passkey at all', async () => {
    await using it = await passkeyFixture();
    for (const passkey of [null, 'x', {}, { id: '../', signature: 1 }])
      expect((await it.send('passkey/sign-in', { passkey })).status).toBe(401);
    for (const passkey of [null, {}, { id: 'AA', clientDataJSON: 'AA' }])
      expect((await it.send('passkey/register', { passkey })).status).toBe(400);
  });
});

describe('a registration is refused when the passkey', () => {
  test.each(FORGERIES)('was %s', async (_what, mischief) => {
    await using it = await passkeyFixture();
    expect(
      await it.register(it.newKeychain(), undefined, undefined, mischief)
    ).toMatchObject({ status: 401, error: REFUSED });
    expect(await it.count('idp_users')).toBe(0);
    expect(await it.count('idp_passkeys')).toBe(0);
  });

  test('brings a certificate the server would have to look up', async () => {
    await using it = await passkeyFixture();
    expect(
      await it.register(it.newKeychain(), undefined, undefined, {
        certificate: true,
      })
    ).toMatchObject({ status: 401, error: REFUSED });
  });

  test('is sent under a different name than it was signed for', async () => {
    await using it = await passkeyFixture();
    const victim = it.newKeychain();
    await it.register(victim);
    const mine = it
      .newKeychain()
      .attest(await it.ask({ purpose: 'create' }), APP_ORIGIN);
    expect(
      await it.send('passkey/register', {
        passkey: { ...mine, id: lastKept(victim).id },
      })
    ).toMatchObject({ status: 401, error: REFUSED });
  });
});

describe('a challenge', () => {
  test('answers only what it was asked for', async () => {
    await using it = await passkeyFixture();
    const keychain = it.newKeychain();
    const { token } = await it.register(keychain);
    const forCreating = await it.ask({ purpose: 'create' });
    const forSigningIn = await it.ask({ purpose: 'sign-in' });
    const forRenewing = await it.ask({ purpose: 'renew-code' }, bearer(token));
    const rogue = it.newKeychain();
    expect(
      await it.send('passkey/register', {
        passkey: rogue.attest(
          { ...forCreating, challenge: forSigningIn.challenge },
          APP_ORIGIN
        ),
      })
    ).toMatchObject({ status: 401, error: EXPIRED });
    for (const challenge of [forCreating.challenge, forRenewing.challenge])
      expect(
        await it.send('passkey/sign-in', {
          passkey: keychain.prove(
            { ...forSigningIn, rpId: RP_ID, challenge },
            APP_ORIGIN
          ),
        })
      ).toMatchObject({ status: 401, error: EXPIRED });
  });

  test('is spent by a failed answer', async () => {
    await using it = await passkeyFixture();
    const keychain = it.newKeychain();
    await it.register(keychain);
    const asked = await it.ask({ purpose: 'sign-in' });
    const forged = keychain.prove(asked, APP_ORIGIN, {
      origin: 'https://evil.example',
    });
    const honest = keychain.prove(asked, APP_ORIGIN);
    expect((await it.send('passkey/sign-in', { passkey: forged })).error).toBe(
      REFUSED
    );
    expect((await it.send('passkey/sign-in', { passkey: honest })).error).toBe(
      EXPIRED
    );
  });

  test('is kept only as a hash and swept once it lapses', async () => {
    await using it = await passkeyFixture();
    const { challenge } = await it.ask({ purpose: 'sign-in' });
    const rows = () =>
      it.db.query(
        sql<Record<string, unknown>>`SELECT * FROM idp_passkey_challenges`
      );
    expect(JSON.stringify(await rows())).not.toContain(challenge);
    it.clock.advance(AUTH_PASSKEY_CHALLENGE_TTL_MS);
    await it.ask({ purpose: 'sign-in' });
    expect(await rows()).toHaveLength(1);
  });
});

describe('connecting a passkey', () => {
  test('needs the session that asked, still open', async () => {
    await using it = await passkeyFixture();
    const dana = await it.signInWithEmail('dana@example.com');
    const erin = await it.signInWithEmail('erin@example.com');
    const keychain = it.newKeychain();
    expect(
      (await it.send('passkey/options', { purpose: 'connect' })).status
    ).toBe(401);
    const asked = await it.ask({ purpose: 'connect' }, bearer(dana.token));
    const passkey = keychain.attest(asked, APP_ORIGIN);
    expect(
      await it.send('passkey/register', { passkey }, bearer(erin.token))
    ).toMatchObject({ status: 401 });
    const again = keychain.attest(
      await it.ask({ purpose: 'connect' }, bearer(dana.token)),
      APP_ORIGIN
    );
    await it.send('sign-out', {}, bearer(dana.token));
    expect(
      await it.send('passkey/register', { passkey: again }, bearer(dana.token))
    ).toMatchObject({ status: 401 });
    expect(await it.count('idp_passkeys')).toBe(0);
  });

  test('is refused when the account already has one', async () => {
    await using it = await passkeyFixture();
    const { token } = await it.register(it.newKeychain());
    expect(
      await it.send('passkey/options', { purpose: 'connect' }, bearer(token))
    ).toMatchObject({ status: 409, error: 'provider_already_linked' });
    expect(await it.sessionStatus(token)).toBe(200);
  });
});

test('passkeys are closed to other sites and to hosts that do not offer them', async () => {
  await using it = await passkeyFixture();
  expect(
    await it.send(
      'passkey/options',
      { purpose: 'sign-in' },
      { origin: 'https://evil.example' }
    )
  ).toMatchObject({ status: 400, error: 'untrusted_origin' });
  expect((await it.send('passkey/options', { purpose: 'steal' })).status).toBe(
    400
  );
  const { passkeys: _offered, ...without } = it.deps;
  const closed = await createAuthApp(without).request(
    'https://auth.example/auth/passkey/options',
    { method: 'POST', body: '{"purpose":"sign-in"}' }
  );
  expect(closed.status).toBe(404);
});
