import { describe, expect, test } from 'bun:test';
import { createAuthApp } from '@platform/sign-in-inhouse-server/create-auth-app';
import {
  registerPasskey,
  renewRecoveryCode,
  signInWithPasskey,
} from '@platform/sign-in-inhouse-server/passkey-accounts';
import { lastKept } from '@platform/sign-in-inhouse-server/passkey-keychain-emulator';
import type { NewPasskey } from '@platform/sign-in-inhouse-server/passkey-repository';
import { verifyAssertion } from '@platform/sign-in-inhouse-server/passkey-verifier';
import { PASSKEY_ERROR } from '@platform/sign-in-inhouse-shared/passkey-ceremony';
import { AUTH_ERROR } from '@platform/sign-in-shared/auth-error-code';
import { APP_ORIGIN, FABRICS } from './email-link-fixture';
import { bearer, passkeyFixture, RP_ID } from './passkey-fixture';

const NOT_JSON = Buffer.from('not json').toString('base64url');

const NEW_PASSKEY: NewPasskey = {
  credentialId: 'bmV3',
  publicKey: 'a2V5',
  signCount: 0,
  transports: [],
};

describe.each(FABRICS)('two answers for one account (%s)', (fabric) => {
  test('connect one passkey when two devices ask at once', async () => {
    await using it = await passkeyFixture({ fabric });
    const phone = await it.signInWithEmail('dana@example.com');
    const laptop = await it.signInWithEmail('dana@example.com');
    const [first, second] = [it.newKeychain(), it.newKeychain()];
    const connect = { purpose: 'connect' };
    const onPhone = first.attest(
      await it.ask(connect, bearer(phone.token)),
      APP_ORIGIN
    );
    const onLaptop = second.attest(
      await it.ask(connect, bearer(laptop.token)),
      APP_ORIGIN
    );
    expect(
      await it.send(
        'passkey/register',
        { passkey: onPhone },
        bearer(phone.token)
      )
    ).toMatchObject({ status: 200, userId: phone.user.id });
    expect(
      await it.send(
        'passkey/register',
        { passkey: onLaptop },
        bearer(laptop.token)
      )
    ).toMatchObject({ status: 409, error: 'provider_already_linked' });
    expect(await it.count('idp_passkeys')).toBe(1);
    expect(await it.sessionStatus(laptop.token)).toBe(200);
    expect((await it.signIn(first)).status).toBe(200);
    expect((await it.signIn(second)).status).toBe(401);
  });

  test("cannot connect another account's passkey", async () => {
    await using it = await passkeyFixture({ fabric });
    const victim = it.newKeychain();
    const { userId } = await it.register(victim);
    const { token } = await it.signInWithEmail('mallory@example.com');
    const answer = await it.register(
      it.newKeychain(),
      { purpose: 'connect' },
      bearer(token),
      { keptAs: { ...lastKept(victim), privateKey: Buffer.alloc(32, 7) } }
    );
    expect(answer).toMatchObject({
      status: 409,
      error: 'identity_already_linked',
      token: '',
    });
    expect(await it.signIn(victim)).toMatchObject({ status: 200, userId });
  });
});

test('nothing opens once the account or its session is gone', async () => {
  await using it = await passkeyFixture();
  const dana = await it.signInWithEmail('dana@example.com');
  const gone = { userId: 'nobody', proofHash: 'old-code' };
  const expired = { error: AUTH_ERROR.expired };
  expect(
    await registerPasskey(
      it.deps,
      { purpose: 'connect', userId: dana.user.id, proofHash: 'ended-session' },
      NEW_PASSKEY
    )
  ).toEqual(expired);
  expect(
    await registerPasskey(it.deps, { purpose: 'recover', ...gone }, NEW_PASSKEY)
  ).toEqual(expired);
  expect(
    await registerPasskey(
      it.deps,
      { purpose: 'create', userId: null, proofHash: null },
      NEW_PASSKEY
    )
  ).toEqual(expired);
  const orphan = { ...NEW_PASSKEY, userId: 'nobody' };
  const refused = { error: PASSKEY_ERROR.passkeyRefused };
  expect(await signInWithPasskey(it.deps, orphan, 1)).toEqual(refused);
  expect(await renewRecoveryCode(it.deps, orphan, 1)).toEqual(refused);
  expect(await it.count('idp_passkeys')).toBe(0);
});

test('a request that is not JSON is turned away at every step', async () => {
  await using it = await passkeyFixture();
  const { token } = await it.register(it.newKeychain());
  const app = createAuthApp(it.deps);
  const statusOf = async (step: string): Promise<number> =>
    (
      await app.request(`https://auth.example/auth/passkey/${step}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...bearer(token) },
        body: '{',
      })
    ).status;
  expect(await statusOf('options')).toBe(400);
  expect(await statusOf('register')).toBe(400);
  expect(await statusOf('sign-in')).toBe(401);
  expect(await statusOf('recovery-code')).toBe(401);
});

test('an answer whose signed part cannot be read is refused', async () => {
  await using it = await passkeyFixture();
  const keychain = it.newKeychain();
  const made = keychain.attest(await it.ask({ purpose: 'create' }), APP_ORIGIN);
  const refused = { status: 401, error: 'passkey_refused' };
  expect(
    await it.send('passkey/register', {
      passkey: { ...made, clientDataJSON: NOT_JSON },
    })
  ).toMatchObject(refused);
  await it.register(keychain);
  const proof = keychain.prove(
    await it.ask({ purpose: 'sign-in' }),
    APP_ORIGIN
  );
  expect(
    await it.send('passkey/sign-in', {
      passkey: { ...proof, clientDataJSON: NOT_JSON },
    })
  ).toMatchObject(refused);
  expect(await it.count('idp_sessions')).toBe(1);
});

test('an account without a passkey has no recovery code to renew', async () => {
  await using it = await passkeyFixture();
  const { token } = await it.signInWithEmail('dana@example.com');
  expect(
    await it.send('passkey/options', { purpose: 'renew-code' }, bearer(token))
  ).toMatchObject({ status: 401, error: 'unknown_passkey' });
});

test('a proof is checked only against the passkey it names', async () => {
  await using it = await passkeyFixture();
  const keychain = it.newKeychain();
  await it.register(keychain);
  const asked = await it.ask({ purpose: 'sign-in' });
  expect(
    await verifyAssertion({
      party: { rpId: RP_ID, rpName: 'Example', origin: APP_ORIGIN },
      challenge: asked.challenge,
      assertion: keychain.prove(asked, APP_ORIGIN),
      passkey: { ...NEW_PASSKEY, userId: 'somebody' },
    })
  ).toBeNull();
});

test('the emulated device makes and uses a passkey, or dismisses the request', async () => {
  await using it = await passkeyFixture();
  const device = it.newKeychain().device(APP_ORIGIN);
  const passkey = await device.create(await it.ask({ purpose: 'create' }));
  expect((await it.send('passkey/register', { passkey })).status).toBe(200);
  const proof = await device.get(await it.ask({ purpose: 'sign-in' }));
  expect((await it.send('passkey/sign-in', { passkey: proof })).status).toBe(
    200
  );
  await expect(
    it
      .newKeychain()
      .device(APP_ORIGIN)
      .get(await it.ask({ purpose: 'sign-in' }))
  ).rejects.toThrow('No passkey was chosen');
});
