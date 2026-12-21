import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { SignInMethodId } from '@pkgs/auth-root-shared-ts/sign-in-method';

export class AuthLinkRequiredError extends Error {
  readonly token: string;
  readonly email: string;
  readonly providers: readonly SignInMethodId[];
  readonly provider: SignInMethodId;

  constructor(args: {
    readonly token: string;
    readonly email: string;
    readonly providers: readonly SignInMethodId[];
    readonly provider: SignInMethodId;
  }) {
    assert.nonEmptyString(
      args.token,
      'auth link required error requires a non-empty token'
    );
    assert.nonEmptyString(
      args.email,
      'auth link required error requires a non-empty email'
    );
    assert.nonEmptyString(
      args.provider,
      'auth link required error requires a non-empty provider'
    );
    assert.array(
      args.providers,
      'auth link required error requires a providers list'
    );
    super('auth: link_required');
    this.name = 'AuthLinkRequiredError';
    this.token = args.token;
    this.email = args.email;
    this.providers = args.providers;
    this.provider = args.provider;
  }
}
