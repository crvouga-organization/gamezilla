import { expect } from 'bun:test';
import {
  connectPasskey,
  createPasskeyAccount,
  recoverWithCode,
  renewRecoveryCode,
  signInWithPasskey,
} from '@platform/sign-in-harness/passkey-actions';
import {
  signOut,
  unlinkProvider,
} from '@platform/sign-in-harness/sign-in-actions';
import { recoveryCodesTold } from '@platform/sign-in-harness/sign-in-codes';
import { recoveryCodeTold } from '@platform/sign-in-inhouse-harness/passkey-flows';
import {
  accountsOnRecord,
  lastOutcome,
  signedInUser,
} from '@platform/sign-in-inhouse-harness/reads';
import { requireActor } from '@platform/sign-in-inhouse-harness/types';
import { AUTH_ERROR } from '@platform/sign-in-shared/auth-error-code';
import type { SignInSteps } from './world';
import { accountOf, device, Given, Then, When } from './world';

async function toldOn(
  w: SignInSteps,
  clientId: string
): Promise<string | null> {
  return await w.s.read((s) =>
    recoveryCodeTold(requireActor(s.clients, clientId))
  );
}

async function noteCode(w: SignInSteps, actor: string): Promise<void> {
  const code = await toldOn(w, device(w, actor));
  if (code === null) throw new Error(`${actor} was told no recovery code`);
  w.codes.set(actor, code);
}

async function expectError(
  w: SignInSteps,
  clientId: string,
  code: string
): Promise<void> {
  expect(await w.s.read(lastOutcome, clientId)).toEqual({
    kind: 'error',
    code,
  });
}

async function useCode(
  w: SignInSteps,
  clientId: string,
  owner: string
): Promise<void> {
  const told = await w.s.read(recoveryCodesTold);
  const at = told.indexOf(w.codes.get(owner) ?? '');
  if (at === -1) throw new Error(`${owner} was told no recovery code`);
  await w.s.apply(recoverWithCode, { clientId, nth: told.length - at });
}

async function unlock(
  w: SignInSteps,
  clientId: string,
  keptBy = clientId
): Promise<void> {
  await w.s.apply(signInWithPasskey, { clientId, keptBy });
}

Given(
  '{actor} has created an account with a passkey',
  async (w, actor: string) => {
    await w.s.apply(createPasskeyAccount, device(w, actor));
    const account = await w.s.read(signedInUser, device(w, actor));
    if (account === null) throw new Error(`${actor} got no account`);
    w.accounts.set(actor, account);
    await noteCode(w, actor);
  }
);

When('{actor} creates an account with a passkey', async (w, actor: string) => {
  await w.s.apply(createPasskeyAccount, device(w, actor));
});

Then('{actor} is told a recovery code', async (w, actor: string) => {
  expect(await toldOn(w, device(w, actor))).not.toBeNull();
});

When(
  '{actor} signs in with their passkey on a second device',
  async (w, actor: string) => {
    await unlock(w, device(w, actor, 2), device(w, actor));
  }
);

Then(
  "{actor}'s second device is signed into the same account",
  async (w, actor: string) => {
    expect(await w.s.read(signedInUser, device(w, actor, 2))).toBe(
      accountOf(w, actor)
    );
  }
);

When(
  '{actor} signs in with their passkey',
  async (w, actor: string) => await unlock(w, device(w, actor))
);

When(
  '{actor} tries to sign in with a/their passkey',
  async (w, actor: string) => await unlock(w, device(w, actor))
);

Given('{actor} has connected a passkey', async (w, actor: string) => {
  await w.s.apply(connectPasskey, device(w, actor));
  await noteCode(w, actor);
});

When('{actor} connects a passkey', async (w, actor: string) => {
  await w.s.apply(connectPasskey, device(w, actor));
});

When('{actor} tries to connect a second passkey', async (w, actor: string) => {
  await w.s.apply(connectPasskey, device(w, actor));
});

Then(
  "{actor}'s sign-in methods are Google and a passkey",
  async (w, actor: string) => {
    const mine = (await w.s.read(accountsOnRecord)).find(
      ({ id }) => id === accountOf(w, actor)
    );
    expect(mine?.methods.map(({ provider }) => provider).sort()).toEqual([
      'google',
      'passkey',
    ]);
  }
);

Then(
  '{actor} is told the account already has a passkey',
  async (w, actor: string) =>
    await expectError(w, device(w, actor), AUTH_ERROR.providerAlreadyLinked)
);

Then(
  '{actor} can still sign in with their passkey',
  async (w, actor: string) => {
    await w.s.apply(signOut, device(w, actor));
    await unlock(w, device(w, actor));
    expect(await w.s.read(signedInUser, device(w, actor))).toBe(
      accountOf(w, actor)
    );
  }
);

Given(
  '{actor} has removed the passkey from their account',
  async (w, actor: string) => {
    await w.s.apply(unlinkProvider, {
      clientId: device(w, actor),
      provider: 'passkey',
    });
    expect(await w.s.read(lastOutcome, device(w, actor))).toEqual({
      kind: 'ok',
    });
  }
);

Then(
  '{actor} is told no account belongs to the passkey',
  async (w, actor: string) =>
    await expectError(w, device(w, actor), 'unknown_passkey')
);

When(
  '{actor} uses their recovery code on a second device',
  async (w, actor: string) => await useCode(w, device(w, actor, 2), actor)
);

Given(
  '{actor} has used their recovery code on a second device',
  async (w, actor: string) => {
    await useCode(w, device(w, actor, 2), actor);
    expect(await w.s.read(signedInUser, device(w, actor, 2))).toBe(
      accountOf(w, actor)
    );
  }
);

Then(
  "{actor}'s second device is told a new recovery code",
  async (w, actor: string) => {
    const code = await toldOn(w, device(w, actor, 2));
    expect(code).not.toBeNull();
    expect(code).not.toBe(w.codes.get(actor) ?? null);
  }
);

When(
  "{actor} uses {actor}'s first recovery code",
  async (w, actor: string, owner: string) =>
    await useCode(w, device(w, actor), owner)
);

Then(
  '{actor} is told the recovery code does not work',
  async (w, actor: string) =>
    await expectError(w, device(w, actor), 'wrong_code')
);

Given('{actor} has replaced their recovery code', async (w, actor: string) => {
  await w.s.apply(renewRecoveryCode, device(w, actor));
  expect(await toldOn(w, device(w, actor))).not.toBe(
    w.codes.get(actor) ?? null
  );
});

Then(
  "the passkey on {actor}'s lost device gets nobody in",
  async (w, actor: string) => {
    await unlock(w, device(w, actor));
    await expectError(w, device(w, actor), 'unknown_passkey');
    expect(await w.s.read(signedInUser, device(w, actor))).toBeNull();
  }
);
