import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { AuthErrorCode } from '@pkgs/auth-root-shared-ts/auth-error-code';

export class AuthFlowError extends Error {
  readonly code: AuthErrorCode;

  constructor(code: AuthErrorCode) {
    assert.nonEmptyString(code, 'auth flow error requires a non-empty code');
    super(`auth: ${code}`);
    this.name = 'AuthFlowError';
    this.code = code;
  }
}
