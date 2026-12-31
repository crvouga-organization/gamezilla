import type { PasskeyClient } from '@platform/sign-in-shared/passkey-client';
import type { LoadPasskeys, SignInCtx } from './auth-client-oauth';
import { watchedValue } from './watched-value';

export function createPasskeyClient(
  ctx: SignInCtx,
  load: LoadPasskeys
): PasskeyClient {
  const unsavedRecoveryCode = watchedValue<string | null>(null);
  return {
    unsavedRecoveryCode,
    attempt: async (asked) =>
      (await load())({ ctx, keep: unsavedRecoveryCode.publish }, asked),
  };
}
