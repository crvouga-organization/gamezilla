import { assert } from '@platform/assert-shared/singleton';
import type { AuthErrorCode } from '@platform/sign-in-shared/auth-error-code';

export class AuthFlowError extends Error {
  readonly code: AuthErrorCode;

  constructor(code: AuthErrorCode) {
    assert.nonEmptyString(code, 'auth flow error requires a non-empty code');
    super(`auth: ${code}`);
    this.name = 'AuthFlowError';
    this.code = code;
  }
}
