import { assert } from '@platform/assert-shared/singleton';
import type { RegisteringPurpose } from '@platform/sign-in-inhouse-shared/passkey-ceremony';
import { PASSKEY_ERROR } from '@platform/sign-in-inhouse-shared/passkey-ceremony';
import type { AuthErrorCode } from '@platform/sign-in-shared/auth-error-code';
import { AUTH_ERROR } from '@platform/sign-in-shared/auth-error-code';
import type { AfterUserChangeCommitted } from '@platform/sign-in-shared/auth-provider-module';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import type { CreateAuthAppDeps } from './create-auth-app-types';
import { IdentityRepository } from './identity-repository';
import { IdpRepository } from './idp-repository';
import type { AskedPasskey } from './passkey-challenge-repository';
import type { NewPasskey, Passkey } from './passkey-repository';
import { PasskeyRepository } from './passkey-repository';
import type { ProviderIdentity } from './provider-identity';
import type { OpenedSession } from './session-answer';

type PasskeyRefusal = {
  readonly error:
    | AuthErrorCode
    | (typeof PASSKEY_ERROR)[keyof typeof PASSKEY_ERROR];
};

type Registered = OpenedSession & {
  readonly recoveryCode: string;
  readonly tellDevices?: AfterUserChangeCommitted | undefined;
};

const EXPIRED: PasskeyRefusal = { error: AUTH_ERROR.expired };

function passkeyIdentity({ credentialId }: NewPasskey): ProviderIdentity {
  return {
    provider: 'passkey',
    providerUserId: credentialId,
    email: null,
    emailVerified: false,
    isPrivateEmail: false,
    name: null,
    picture: null,
    accessToken: null,
    refreshToken: null,
  };
}

type RegisterArgs = {
  readonly purpose: RegisteringPurpose;
  readonly userId: string;
  readonly proofHash: string | null;
  readonly passkey: NewPasskey;
};

class PasskeyAccounts {
  private readonly users: IdpRepository;
  private readonly identities: IdentityRepository;
  private readonly passkeys: PasskeyRepository;

  constructor(
    private readonly tx: SqlTx,
    private readonly deps: CreateAuthAppDeps
  ) {
    assert.ok(
      deps.sessionLifetimeMs === undefined || deps.sessionLifetimeMs > 0,
      'a passkey opens a session that lasts'
    );
    this.users = new IdpRepository(tx, deps.clock, deps.createId, deps.secret);
    this.identities = new IdentityRepository(tx, deps.clock, deps.createId);
    this.passkeys = new PasskeyRepository(tx, deps);
  }

  private async attach(userId: string, passkey: NewPasskey): Promise<void> {
    const owner = await this.identities.insert(
      userId,
      passkeyIdentity(passkey)
    );
    assert.ok(owner === userId, 'a passkey opens only its own account');
  }

  async create({
    userId,
    passkey,
  }: RegisterArgs): Promise<Registered | PasskeyRefusal> {
    const recoveryCode = await this.passkeys.add(userId, passkey);
    if (recoveryCode === null)
      return { error: AUTH_ERROR.identityAlreadyLinked };
    await this.attach(userId, passkey);
    const user = { id: userId, email: null, name: null, image: null };
    await this.users.insertUser(user);
    const session = await this.users.createSession(
      userId,
      this.deps.sessionLifetimeMs
    );
    return { user, session, recoveryCode };
  }

  async connect({
    userId,
    proofHash,
    passkey,
  }: RegisterArgs): Promise<Registered | PasskeyRefusal> {
    const user = await this.users.holdUser(userId);
    if (
      user === null ||
      proofHash === null ||
      !(await this.users.isSessionLive(userId, proofHash))
    )
      return EXPIRED;
    if ((await this.passkeys.findForUser(userId)) !== null)
      return { error: AUTH_ERROR.providerAlreadyLinked };
    const recoveryCode = await this.passkeys.add(userId, passkey);
    if (recoveryCode === null)
      return { error: AUTH_ERROR.identityAlreadyLinked };
    await this.attach(userId, passkey);
    await this.users.deleteSessionByHash(proofHash);
    const session = await this.users.createSession(
      userId,
      this.deps.sessionLifetimeMs
    );
    return { user, session, recoveryCode };
  }

  async recover({
    userId,
    proofHash,
    passkey,
  }: RegisterArgs): Promise<Registered | PasskeyRefusal> {
    const user = await this.users.holdUser(userId);
    if (user === null || proofHash === null) return EXPIRED;
    const holder = await this.passkeys.find(passkey.credentialId);
    if (holder !== null && holder.userId !== userId)
      return { error: AUTH_ERROR.identityAlreadyLinked };
    const recoveryCode = await this.passkeys.replace({
      userId,
      codeHash: proofHash,
      passkey,
    });
    if (recoveryCode === null)
      return { error: PASSKEY_ERROR.recoveryCodeRefused };
    await this.identities.remove(userId, 'passkey');
    await this.attach(userId, passkey);
    await this.users.deleteSessionsForUser(userId);
    await this.users.abandonLinksTo(userId);
    const session = await this.users.createSession(
      userId,
      this.deps.sessionLifetimeMs
    );
    const tellDevices = await this.deps.onUserChanged?.(userId, this.tx);
    return { user, session, recoveryCode, tellDevices };
  }

  async signIn(
    passkey: Passkey,
    signCount: number
  ): Promise<OpenedSession | PasskeyRefusal> {
    const { userId } = passkey;
    const user = await this.users.holdUser(userId);
    if (user === null || !(await this.passkeys.advance(passkey, signCount)))
      return { error: PASSKEY_ERROR.passkeyRefused };
    await this.identities.refresh(passkeyIdentity(passkey));
    const session = await this.users.createSession(
      userId,
      this.deps.sessionLifetimeMs
    );
    return { user, session };
  }

  async renewCode(
    passkey: Passkey,
    signCount: number
  ): Promise<{ readonly recoveryCode: string } | PasskeyRefusal> {
    const user = await this.users.holdUser(passkey.userId);
    if (user === null || !(await this.passkeys.advance(passkey, signCount)))
      return { error: PASSKEY_ERROR.passkeyRefused };
    const recoveryCode = await this.passkeys.renewCode(passkey.userId);
    assert.defined(recoveryCode, 'a held passkey keeps its recovery code');
    return recoveryCode === null
      ? { error: PASSKEY_ERROR.passkeyRefused }
      : { recoveryCode };
  }
}

export async function registerPasskey(
  deps: CreateAuthAppDeps,
  asked: AskedPasskey & { readonly purpose: RegisteringPurpose },
  passkey: NewPasskey
): Promise<Registered | PasskeyRefusal> {
  const { purpose, userId, proofHash } = asked;
  if (userId === null) return EXPIRED;
  const outcome = await deps.getSql().transaction((tx) =>
    new PasskeyAccounts(tx, deps)[purpose]({
      purpose,
      userId,
      proofHash,
      passkey,
    })
  );
  if ('tellDevices' in outcome) await outcome.tellDevices?.();
  return outcome;
}

export async function signInWithPasskey(
  deps: CreateAuthAppDeps,
  passkey: Passkey,
  signCount: number
): Promise<OpenedSession | PasskeyRefusal> {
  return await deps
    .getSql()
    .transaction((tx) =>
      new PasskeyAccounts(tx, deps).signIn(passkey, signCount)
    );
}

export async function renewRecoveryCode(
  deps: CreateAuthAppDeps,
  passkey: Passkey,
  signCount: number
): Promise<{ readonly recoveryCode: string } | PasskeyRefusal> {
  return await deps
    .getSql()
    .transaction((tx) =>
      new PasskeyAccounts(tx, deps).renewCode(passkey, signCount)
    );
}
