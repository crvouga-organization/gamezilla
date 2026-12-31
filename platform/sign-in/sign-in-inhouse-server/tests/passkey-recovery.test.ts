import { describe, expect, test } from 'bun:test';
import type { CreateAuthAppDeps } from '@platform/sign-in-inhouse-server/create-auth-app-types';
import { createAuthServerAdapter } from '@platform/sign-in-inhouse-server/create-auth-server-adapter';
import { fieldOf } from '@platform/sign-in-inhouse-server/json-record';
import { lastKept } from '@platform/sign-in-inhouse-server/passkey-keychain-emulator';
import sql from '@platform/sql-shared/sql';
import { APP_ORIGIN, FABRICS } from './email-link-fixture';
import { bearer, passkeyFixture } from './passkey-fixture';

const WRONG_CODE = 'recovery_code_refused';

describe.each(FABRICS)('a recovery code (%s)', (fabric) => {
  test('puts a new passkey on the account and shuts out everything older', async () => {
    const told: string[] = [];
    const onUserChanged: NonNullable<CreateAuthAppDeps['onUserChanged']> = (
      userId
    ) => Promise.resolve(() => Promise.resolve(void told.push(userId)));
    await using it = await passkeyFixture({ fabric, onUserChanged });
    const lost = it.newKeychain();
    const made = await it.register(lost);
    const found = it.newKeychain();
    const code = made.recoveryCode.toLowerCase().replaceAll('-', ' ');
    const back = await it.register(found, { purpose: 'recover', code });
    expect(back).toMatchObject({ status: 200, userId: made.userId });
    expect(back.recoveryCode).not.toBe(made.recoveryCode);
    expect(told).toEqual([made.userId]);
    expect(await it.sessionStatus(made.token)).toBe(401);
    expect(await it.sessionStatus(back.token)).toBe(200);
    expect(await it.signIn(lost)).toMatchObject({
      status: 401,
      error: 'unknown_passkey',
    });
    expect(await it.signIn(found)).toMatchObject({
      status: 200,
      userId: made.userId,
    });
    expect(await it.count('idp_accounts')).toBe(1);
  });

  test('works once, even for two devices at the same time', async () => {
    await using it = await passkeyFixture({ fabric });
    const { recoveryCode: code } = await it.register(it.newKeychain());
    const recovering = { purpose: 'recover', code };
    const devices = [it.newKeychain(), it.newKeychain()];
    const passkeys = [];
    for (const device of devices)
      passkeys.push(device.attest(await it.ask(recovering), APP_ORIGIN));
    const answers = await Promise.all(
      passkeys.map((passkey) => it.send('passkey/register', { passkey }))
    );
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 401]);
    expect(
      await it.send('passkey/options', { purpose: 'recover', code })
    ).toMatchObject({ status: 401, error: WRONG_CODE });
  });
});

test('a wrong recovery code opens nothing', async () => {
  await using it = await passkeyFixture();
  await it.register(it.newKeychain());
  for (const code of [
    undefined,
    '',
    'hello',
    '00000-00000-00000-00000-00000',
    '%',
  ])
    expect(
      await it.send('passkey/options', { purpose: 'recover', code })
    ).toMatchObject({ status: 401, error: WRONG_CODE });
});

test('a recovery code is kept only as a hash', async () => {
  await using it = await passkeyFixture();
  const { recoveryCode } = await it.register(it.newKeychain());
  const kept = JSON.stringify(
    await it.db.query(sql<Record<string, unknown>>`SELECT * FROM idp_passkeys`)
  );
  expect(kept).not.toContain(recoveryCode);
  expect(kept).not.toContain(recoveryCode.replaceAll('-', ''));
});

test("recovering cannot take another account's passkey", async () => {
  await using it = await passkeyFixture();
  const victim = it.newKeychain();
  await it.register(victim);
  const { recoveryCode: code } = await it.register(it.newKeychain());
  expect(
    await it.register(
      it.newKeychain(),
      { purpose: 'recover', code },
      {},
      {
        keptAs: { ...lastKept(victim), privateKey: Buffer.alloc(32, 7) },
      }
    )
  ).toMatchObject({ status: 409, error: 'identity_already_linked' });
  expect((await it.signIn(victim)).status).toBe(200);
});

describe('a new recovery code', () => {
  test('replaces the old one after the device is unlocked', async () => {
    await using it = await passkeyFixture();
    const keychain = it.newKeychain();
    const { token, recoveryCode: old } = await it.register(keychain);
    const asked = await it.ask({ purpose: 'renew-code' }, bearer(token));
    expect(asked.allowCredentials.map(({ id }) => id)).toEqual([
      lastKept(keychain).id,
    ]);
    const answer = await it.send(
      'passkey/recovery-code',
      { passkey: keychain.prove(asked, APP_ORIGIN) },
      bearer(token)
    );
    expect(answer.status).toBe(200);
    expect(answer.recoveryCode).not.toBe(old);
    expect(
      (await it.send('passkey/options', { purpose: 'recover', code: old }))
        .status
    ).toBe(401);
    expect(
      (
        await it.send('passkey/options', {
          purpose: 'recover',
          code: answer.recoveryCode,
        })
      ).status
    ).toBe(200);
  });

  test('is not given to a stolen session or for another passkey', async () => {
    await using it = await passkeyFixture();
    const victim = await it.register(it.newKeychain());
    const thief = it.newKeychain();
    await it.register(thief);
    const asked = await it.ask({ purpose: 'renew-code' }, bearer(victim.token));
    const passkey = thief.prove({ ...asked, allowCredentials: [] }, APP_ORIGIN);
    expect(
      await it.send('passkey/recovery-code', { passkey }, bearer(victim.token))
    ).toMatchObject({ status: 401, error: 'passkey_refused' });
    expect(
      (await it.send('passkey/options', { purpose: 'renew-code' })).status
    ).toBe(401);
    expect((await it.send('passkey/recovery-code', { passkey })).status).toBe(
      401
    );
  });
});

describe('a new recovery code asked for with a named passkey', () => {
  // regression: a-security-key-could-not-renew-the-recovery-code
  test('is given when the device leaves out whose passkey it is', async () => {
    await using it = await passkeyFixture();
    const keychain = it.newKeychain();
    const { token } = await it.register(keychain);
    const asked = await it.ask({ purpose: 'renew-code' }, bearer(token));
    const passkey = {
      ...keychain.prove(asked, APP_ORIGIN),
      userHandle: null,
    };
    expect(
      (await it.send('passkey/recovery-code', { passkey }, bearer(token)))
        .status
    ).toBe(200);
  });

  test('is not given when the passkey names or belongs to somebody else', async () => {
    await using it = await passkeyFixture();
    const mine = it.newKeychain();
    const { token } = await it.register(mine);
    const other = it.newKeychain();
    await it.register(other);
    const forMine = await it.ask({ purpose: 'renew-code' }, bearer(token));
    const wrongName = {
      ...mine.prove(forMine, APP_ORIGIN),
      userHandle: lastKept(other).userHandle,
    };
    const forOther = await it.ask({ purpose: 'renew-code' }, bearer(token));
    const wrongPasskey = {
      ...other.prove({ ...forOther, allowCredentials: [] }, APP_ORIGIN),
      userHandle: null,
    };
    for (const passkey of [wrongName, wrongPasskey])
      expect(
        await it.send('passkey/recovery-code', { passkey }, bearer(token))
      ).toMatchObject({ status: 401, error: 'passkey_refused' });
  });
});

test('removing the passkey also ends its recovery code', async () => {
  await using it = await passkeyFixture();
  const dana = await it.signInWithEmail('dana@example.com');
  const keychain = it.newKeychain();
  const { token, recoveryCode: code } = await it.register(
    keychain,
    { purpose: 'connect' },
    bearer(dana.token)
  );
  const removed = await it.send(
    'identities/unlink',
    { provider: 'passkey' },
    bearer(token)
  );
  expect(fieldOf(removed.body, 'removed')).toBe(true);
  expect((await it.signIn(keychain)).error).toBe('unknown_passkey');
  expect(
    (await it.send('passkey/options', { purpose: 'recover', code })).error
  ).toBe(WRONG_CODE);
  expect(
    await it.register(it.newKeychain(), { purpose: 'connect' }, bearer(token))
  ).toMatchObject({ status: 200, userId: dana.user.id });
});

test('the only way in cannot be removed', async () => {
  await using it = await passkeyFixture();
  const { token } = await it.register(it.newKeychain());
  expect(
    await it.send('identities/unlink', { provider: 'passkey' }, bearer(token))
  ).toMatchObject({ status: 409, error: 'last_identity' });
});

test.each(FABRICS)(
  'erasing the account erases its passkey (%s)',
  async (fabric) => {
    await using it = await passkeyFixture({ fabric });
    const keychain = it.newKeychain();
    const { token, userId, recoveryCode: code } = await it.register(keychain);
    const asked = await it.ask({ purpose: 'recover', code });
    await it.ask({ purpose: 'renew-code' }, bearer(token));
    await it.db.transaction(async (tx) => {
      await createAuthServerAdapter(it.deps).deleteUser(userId, tx);
    });
    for (const table of ['idp_users', 'idp_passkeys', 'idp_accounts'] as const)
      expect(await it.count(table)).toBe(0);
    expect((await it.signIn(keychain)).error).toBe('unknown_passkey');
    expect(
      await it.send('passkey/register', {
        passkey: it.newKeychain().attest(asked, APP_ORIGIN),
      })
    ).toMatchObject({ status: 401, error: 'expired' });
    expect(await it.count('idp_users')).toBe(0);
  }
);
