import { expect, test } from 'bun:test';
import { bearer, passkeyFixture } from './passkey-fixture';

async function statementsFor(
  statements: { length: number },
  work: () => Promise<unknown>
): Promise<number> {
  statements.length = 0;
  await work();
  return statements.length;
}

test('passkeys cost a fixed handful of statements over two requests', async () => {
  await using it = await passkeyFixture();
  const keychain = it.newKeychain();
  const { statements } = it;
  expect({
    creating: await statementsFor(statements, () => it.register(keychain)),
    signingIn: await statementsFor(statements, () => it.signIn(keychain)),
  }).toEqual({ creating: 8, signingIn: 8 });
  const dana = await it.signInWithEmail('dana@example.com');
  const { recoveryCode: code } = await it.register(
    it.newKeychain(),
    { purpose: 'connect' },
    bearer(dana.token)
  );
  expect(
    await statementsFor(statements, () =>
      it.register(it.newKeychain(), { purpose: 'recover', code })
    )
  ).toBe(13);
});
