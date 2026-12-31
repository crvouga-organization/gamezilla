import type {
  PasskeyAssertion,
  RegisteringPurpose,
} from '@platform/sign-in-inhouse-shared/passkey-ceremony';
import {
  isPasskeyPurpose,
  PASSKEY_ERROR,
} from '@platform/sign-in-inhouse-shared/passkey-ceremony';
import { normalizeRecoveryCode } from '@platform/sign-in-inhouse-shared/recovery-code';
import { hashAuthSecret } from '@platform/sign-in-inhouse-shared/token-hash';
import { AUTH_ERROR } from '@platform/sign-in-shared/auth-error-code';
import type { Context } from 'hono';
import {
  bearerUserId,
  readBearer,
  readStringField,
} from './auth-route-handlers';
import type { CreateAuthAppDeps } from './create-auth-app-types';
import { fieldOf } from './json-record';
import {
  registerPasskey,
  renewRecoveryCode,
  signInWithPasskey,
} from './passkey-accounts';
import type { AskedPasskey } from './passkey-challenge-repository';
import { PasskeyChallengeRepository } from './passkey-challenge-repository';
import {
  creationOptions,
  PASSKEY_ALGORITHMS,
  passkeyLabel,
  readAssertion,
  readAttestation,
  requestOptions,
  userHandleFor,
} from './passkey-options';
import type { PasskeyRelyingParty } from './passkey-relying-party';
import type { Passkey } from './passkey-repository';
import { PasskeyRepository } from './passkey-repository';
import { answerWithSession } from './session-answer';

const loadVerifier = () => import('./passkey-verifier');

const REGISTERING: readonly RegisteringPurpose[] = [
  'create',
  'connect',
  'recover',
];

type Refusal = { readonly error: string };
type Proven = { readonly passkey: Passkey; readonly signCount: number };

function refuse(c: Context, { error }: Refusal): Response {
  const conflict =
    error === AUTH_ERROR.identityAlreadyLinked ||
    error === AUTH_ERROR.providerAlreadyLinked;
  return c.json({ error }, conflict ? 409 : 401);
}

async function signedInAsker(
  c: Context,
  deps: CreateAuthAppDeps
): Promise<{ readonly userId: string; readonly proofHash: string } | null> {
  const token = readBearer(c.req.header('authorization'));
  const userId = await bearerUserId(c, deps);
  return token === null || userId === null
    ? null
    : { userId, proofHash: hashAuthSecret(deps.secret, token) };
}

async function codeHolder(
  passkeys: PasskeyRepository,
  raw: unknown
): Promise<AskedPasskey | null> {
  const code = normalizeRecoveryCode(readStringField(raw, 'code'));
  if (code === null) return null;
  const proofHash = passkeys.codeHash(code);
  const userId = await passkeys.ownerOfCode(proofHash);
  return userId === null ? null : { userId, proofHash };
}

async function askerFor(
  c: Context,
  deps: CreateAuthAppDeps,
  purpose: RegisteringPurpose,
  raw: unknown
): Promise<
  { readonly userId: string; readonly proofHash: string | null } | Refusal
> {
  if (purpose === 'create') return { userId: deps.createId(), proofHash: null };
  const passkeys = new PasskeyRepository(deps.getSql(), deps);
  if (purpose === 'connect') {
    const asker = await signedInAsker(c, deps);
    if (asker === null) return { error: 'unauthorized' };
    const connected = await passkeys.findForUser(asker.userId);
    return connected === null
      ? asker
      : { error: AUTH_ERROR.providerAlreadyLinked };
  }
  const holder = await codeHolder(passkeys, raw);
  return holder?.userId == null
    ? { error: PASSKEY_ERROR.recoveryCodeRefused }
    : { userId: holder.userId, proofHash: holder.proofHash };
}

export async function handleOptions(
  c: Context,
  deps: CreateAuthAppDeps,
  party: PasskeyRelyingParty
): Promise<Response> {
  const raw: unknown = await c.req.json().catch(() => null);
  const purpose = readStringField(raw, 'purpose');
  if (!isPasskeyPurpose(purpose)) {
    return c.json({ error: 'invalid_request' }, 400);
  }
  const db = deps.getSql();
  const challenges = new PasskeyChallengeRepository(db, deps);
  if (purpose === 'sign-in') {
    const challenge = await challenges.ask(purpose, {
      userId: null,
      proofHash: null,
    });
    return c.json(requestOptions({ party, challenge, only: null }), 200);
  }
  if (purpose === 'renew-code') {
    const asker = await signedInAsker(c, deps);
    if (asker === null) return refuse(c, { error: 'unauthorized' });
    const only = await new PasskeyRepository(db, deps).findForUser(
      asker.userId
    );
    if (only === null)
      return refuse(c, { error: PASSKEY_ERROR.unknownPasskey });
    const challenge = await challenges.ask(purpose, asker);
    return c.json(requestOptions({ party, challenge, only }), 200);
  }
  const asker = await askerFor(c, deps, purpose, raw);
  if ('error' in asker) return refuse(c, asker);
  const challenge = await challenges.ask(purpose, asker);
  return c.json(
    creationOptions({
      party,
      challenge,
      userId: asker.userId,
      label: passkeyLabel(readStringField(raw, 'name'), party.rpName),
    }),
    200
  );
}

export async function handleRegister(
  c: Context,
  deps: CreateAuthAppDeps,
  party: PasskeyRelyingParty
): Promise<Response> {
  const raw: unknown = await c.req.json().catch(() => null);
  const attestation = readAttestation(fieldOf(raw, 'passkey'));
  if (attestation === null) return c.json({ error: 'invalid_request' }, 400);
  const { challengeIn, verifyAttestation } = await loadVerifier();
  const challenge = challengeIn(attestation.clientDataJSON);
  if (challenge === null)
    return refuse(c, { error: PASSKEY_ERROR.passkeyRefused });
  const asked = await new PasskeyChallengeRepository(deps.getSql(), deps).spend(
    challenge,
    REGISTERING
  );
  if (asked === null) return refuse(c, { error: AUTH_ERROR.expired });
  if (asked.purpose === 'connect') {
    const asker = await signedInAsker(c, deps);
    if (asker?.proofHash !== asked.proofHash)
      return refuse(c, { error: 'unauthorized' });
  }
  const passkey = await verifyAttestation({
    party,
    challenge,
    attestation,
    algorithms: PASSKEY_ALGORITHMS,
  });
  if (passkey === null)
    return refuse(c, { error: PASSKEY_ERROR.passkeyRefused });
  const outcome = await registerPasskey(deps, asked, passkey);
  if ('error' in outcome) return refuse(c, outcome);
  const { recoveryCode } = outcome;
  return answerWithSession(c, deps, outcome, { recoveryCode });
}

function belongsTo(
  { userHandle }: PasskeyAssertion,
  { userId }: Passkey,
  asked: AskedPasskey
): boolean {
  if (userHandle === null) return asked.userId === userId;
  return userHandle === userHandleFor(userId);
}

async function prove(
  deps: CreateAuthAppDeps,
  party: PasskeyRelyingParty,
  raw: unknown,
  purpose: 'sign-in' | 'renew-code'
): Promise<(Proven & { readonly asked: AskedPasskey }) | Refusal> {
  const refused = { error: PASSKEY_ERROR.passkeyRefused };
  const assertion = readAssertion(fieldOf(raw, 'passkey'));
  if (assertion === null) return refused;
  const { challengeIn, verifyAssertion } = await loadVerifier();
  const challenge = challengeIn(assertion.clientDataJSON);
  if (challenge === null) return refused;
  const db = deps.getSql();
  const asked = await new PasskeyChallengeRepository(db, deps).spend(
    challenge,
    [purpose]
  );
  if (asked === null) return { error: AUTH_ERROR.expired };
  const passkey = await new PasskeyRepository(db, deps).find(assertion.id);
  if (passkey === null) return { error: PASSKEY_ERROR.unknownPasskey };
  const proven = await verifyAssertion({
    party,
    challenge,
    assertion,
    passkey,
  });
  if (proven === null || !belongsTo(assertion, passkey, asked)) return refused;
  return { passkey, signCount: proven.signCount, asked };
}

export async function handleSignIn(
  c: Context,
  deps: CreateAuthAppDeps,
  party: PasskeyRelyingParty
): Promise<Response> {
  const raw: unknown = await c.req.json().catch(() => null);
  const proven = await prove(deps, party, raw, 'sign-in');
  if ('error' in proven) return refuse(c, proven);
  const outcome = await signInWithPasskey(
    deps,
    proven.passkey,
    proven.signCount
  );
  return 'error' in outcome
    ? refuse(c, outcome)
    : answerWithSession(c, deps, outcome);
}

export async function handleRenewCode(
  c: Context,
  deps: CreateAuthAppDeps,
  party: PasskeyRelyingParty
): Promise<Response> {
  const asker = await signedInAsker(c, deps);
  if (asker === null) return refuse(c, { error: 'unauthorized' });
  const raw: unknown = await c.req.json().catch(() => null);
  const proven = await prove(deps, party, raw, 'renew-code');
  if ('error' in proven) return refuse(c, proven);
  const { passkey, signCount, asked } = proven;
  if (
    asked.proofHash !== asker.proofHash ||
    asked.userId !== passkey.userId ||
    asker.userId !== passkey.userId
  )
    return refuse(c, { error: PASSKEY_ERROR.passkeyRefused });
  const outcome = await renewRecoveryCode(deps, passkey, signCount);
  return 'error' in outcome ? refuse(c, outcome) : c.json(outcome, 200);
}
