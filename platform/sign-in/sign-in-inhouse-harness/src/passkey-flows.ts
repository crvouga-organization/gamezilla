import { AUTH_ERROR } from '@platform/sign-in-shared/auth-error-code';
import type { PasskeyClient } from '@platform/sign-in-shared/passkey-client';
import { expectSwappedSession } from './account-flows';
import { runClient } from './actor';
import { expectOutcome, violate } from './checks';
import { expectedUserOf, settleSignedIn } from './client-flows';
import type { SeenIdentity } from './model';
import { attachIdentity, identitiesOf, identityKey } from './model';
import { endToken, endUserSessions } from './session-model';
import type { ActorOutcome, ActorState, AuthSurface } from './types';

type Expected = 'ok' | 'failed' | { readonly error: string };

function passkeysOf({ id, port }: ActorState): PasskeyClient {
  if (port.passkeys === undefined)
    throw new Error(`${id} has no way to use a passkey`);
  return port.passkeys;
}

function passkeyIdentity(sub: string): SeenIdentity {
  return {
    provider: 'passkey',
    sub,
    email: null,
    verified: false,
    isPrivate: false,
  };
}

export function lastPasskeyOf({ keychain }: ActorState): string | null {
  return keychain.kept().at(-1)?.id ?? null;
}

export function recoveryCodeTold(actor: ActorState): string | null {
  return passkeysOf(actor).unsavedRecoveryCode.getSnapshot();
}

async function runPasskeys(
  actor: ActorState,
  call: (passkeys: PasskeyClient) => Promise<void>
): Promise<ActorOutcome> {
  const passkeys = passkeysOf(actor);
  passkeys.unsavedRecoveryCode.publish(null);
  actor.signedWith = null;
  return await runClient(actor, () => call(passkeys));
}

function noteRegistered(
  s: AuthSurface,
  actor: ActorState,
  args: { readonly context: string; readonly userId: string }
): void {
  const { context, userId } = args;
  const passkey = lastPasskeyOf(actor);
  if (passkey === null) {
    violate(s, `${context}: reported success but kept no passkey`);
    return;
  }
  attachIdentity(s.model, userId, passkeyIdentity(passkey));
  noteCode(s, actor, args);
}

function noteCode(
  s: AuthSurface,
  actor: ActorState,
  { context, userId }: { readonly context: string; readonly userId: string }
): void {
  const code = recoveryCodeTold(actor);
  if (code === null) violate(s, `${context}: told no recovery code`);
  else s.model.recoveryCodes.set(userId, code);
}

export async function createPasskeyAccountFlow(
  s: AuthSurface,
  actor: ActorState
): Promise<void> {
  const context = `${actor.id} create an account with a passkey`;
  const previous = s.model.sessions.get(actor.id)?.token ?? null;
  const outcome = await runPasskeys(actor, (passkeys) =>
    passkeys.attempt({ purpose: 'create', name: actor.id })
  );
  if (!expectOutcome(s, context, outcome, actor.online ? 'ok' : 'failed'))
    return;
  if (!actor.online) return;
  if (previous !== null) endToken(s.model, previous);
  const userId = await settleSignedIn(s, actor, context, 'new');
  if (userId !== null) noteRegistered(s, actor, { context, userId });
}

export async function signInWithPasskeyFlow(
  s: AuthSurface,
  actor: ActorState,
  keptBy: ActorState
): Promise<void> {
  const context = `${actor.id} sign in with the passkey ${keptBy.id} keeps`;
  const previous = s.model.sessions.get(actor.id)?.token ?? null;
  const passkey = lastPasskeyOf(keptBy);
  const owner =
    passkey === null
      ? undefined
      : s.model.identities.get(identityKey('passkey', passkey))?.userId;
  actor.unlocks = keptBy.keychain;
  const outcome = await runPasskeys(actor, (passkeys) =>
    passkeys.attempt({ purpose: 'sign-in' })
  );
  actor.unlocks = actor.keychain;
  const expected = ((): Expected => {
    if (!actor.online) return 'failed';
    if (passkey === null) return { error: AUTH_ERROR.cancelled };
    return owner === undefined ? { error: 'unknown_passkey' } : 'ok';
  })();
  if (!expectOutcome(s, context, outcome, expected) || owner === undefined)
    return;
  if (expected !== 'ok') return;
  if (previous !== null) endToken(s.model, previous);
  await settleSignedIn(s, actor, context, [owner]);
}

export async function connectPasskeyFlow(
  s: AuthSurface,
  actor: ActorState
): Promise<void> {
  const context = `${actor.id} connect a passkey`;
  const userId = expectedUserOf(s, actor);
  const previous = s.model.sessions.get(actor.id)?.token ?? null;
  const outcome = await runPasskeys(actor, (passkeys) =>
    passkeys.attempt({ purpose: 'connect', name: actor.id })
  );
  if (!actor.online || userId === null) {
    const expected = actor.online ? { error: 'refused' } : 'failed';
    expectOutcome(s, context, outcome, expected);
    return;
  }
  if (identitiesOf(s.model, userId).some((one) => one.provider === 'passkey')) {
    const error = AUTH_ERROR.providerAlreadyLinked;
    expectOutcome(s, context, outcome, { error });
    return;
  }
  if (!expectOutcome(s, context, outcome, 'ok')) return;
  noteRegistered(s, actor, { context, userId });
  await expectSwappedSession(s, actor, { context, userId, previous });
}

export async function recoverWithCodeFlow(
  s: AuthSurface,
  actor: ActorState,
  code: string
): Promise<void> {
  const context = `${actor.id} use a recovery code`;
  const previous = s.model.sessions.get(actor.id)?.token ?? null;
  const userId = [...s.model.recoveryCodes].find(
    ([, current]) => current === code
  )?.[0];
  const outcome = await runPasskeys(actor, (passkeys) =>
    passkeys.attempt({ purpose: 'recover', code })
  );
  if (!actor.online || userId === undefined) {
    const expected = actor.online ? { error: 'wrong_code' } : 'failed';
    expectOutcome(s, context, outcome, expected);
    return;
  }
  if (!expectOutcome(s, context, outcome, 'ok')) return;
  if (previous !== null) endToken(s.model, previous);
  endUserSessions(s.model, userId);
  for (const { provider, sub } of identitiesOf(s.model, userId))
    if (provider === 'passkey')
      s.model.identities.delete(identityKey(provider, sub));
  noteRegistered(s, actor, { context, userId });
  await settleSignedIn(s, actor, context, [userId]);
}

export async function renewRecoveryCodeFlow(
  s: AuthSurface,
  actor: ActorState
): Promise<void> {
  const context = `${actor.id} replace the recovery code`;
  const userId = expectedUserOf(s, actor);
  const mine =
    userId === null
      ? undefined
      : identitiesOf(s.model, userId).find((one) => one.provider === 'passkey');
  const holds = actor.keychain.kept().some(({ id }) => id === mine?.sub);
  const outcome = await runPasskeys(actor, (passkeys) =>
    passkeys.attempt({ purpose: 'renew-code' })
  );
  const expected = ((): Expected => {
    if (!actor.online) return 'failed';
    if (userId === null) return { error: 'refused' };
    if (mine === undefined) return { error: 'unknown_passkey' };
    return holds ? 'ok' : { error: AUTH_ERROR.cancelled };
  })();
  if (!expectOutcome(s, context, outcome, expected)) return;
  if (expected === 'ok' && userId !== null)
    noteCode(s, actor, { context, userId });
}

export async function signInWithPasskeyKept(
  device: ActorState,
  holders: readonly ActorState[],
  passkey: string
): Promise<boolean> {
  const holder = holders.find(({ keychain }) =>
    keychain.kept().some(({ id }) => id === passkey)
  );
  if (holder === undefined) return false;
  device.unlocks = {
    ...holder.keychain,
    device: (origin) => ({
      ...holder.keychain.device(origin),
      get: (options) =>
        holder.keychain.device(origin).get({
          ...options,
          allowCredentials: [
            { type: 'public-key', id: passkey, transports: [] },
          ],
        }),
    }),
  };
  await runClient(device, () =>
    passkeysOf(device).attempt({ purpose: 'sign-in' })
  );
  return true;
}
