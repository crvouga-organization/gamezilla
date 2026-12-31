import { AuthFlowError } from '@platform/sign-in-client/auth-flow-error';
import { AUTH_ERROR } from '@platform/sign-in-shared/auth-error-code';
import { PasskeyRefusedError } from '@platform/sign-in-shared/passkey-client';
import { recordOf } from './auth-client-http';

export function passkeysUnavailable(): PasskeyRefusedError {
  return new PasskeyRefusedError('unavailable');
}

const DISMISSED = ['NotAllowedError', 'AbortError'];
const UNSUPPORTED = ['NotSupportedError', 'SecurityError', 'ConstraintError'];

function deviceFailure(error: unknown): unknown {
  const name =
    recordOf(error)['name'] ?? (error instanceof Error && error.name);
  if (typeof name !== 'string') return error;
  if (DISMISSED.includes(name)) return new AuthFlowError(AUTH_ERROR.cancelled);
  if (UNSUPPORTED.includes(name)) return passkeysUnavailable();
  return error;
}

export async function onPasskeyDevice<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw deviceFailure(error);
  }
}
