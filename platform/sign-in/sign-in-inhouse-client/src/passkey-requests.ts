import { AuthFlowError } from '@platform/sign-in-client/auth-flow-error';
import type {
  LoadPasskeyDevice,
  PasskeyCreationOptions,
  PasskeyPurpose,
  PasskeyRequestOptions,
} from '@platform/sign-in-inhouse-shared/passkey-ceremony';
import { PASSKEY_ERROR } from '@platform/sign-in-inhouse-shared/passkey-ceremony';
import { isAuthErrorCode } from '@platform/sign-in-shared/auth-error-code';
import type { PasskeyAttempt } from '@platform/sign-in-shared/passkey-client';
import { PasskeyRefusedError } from '@platform/sign-in-shared/passkey-client';
import { apiUrl, postJson, recordOf } from './auth-client-http';
import type { SignInCtx } from './auth-client-oauth';
import { persistSessionFromResponse } from './auth-client-oauth';
import { onPasskeyDevice } from './device-refusal';
import { retireReplacedSession } from './email-link-auth-client';

export type PasskeyArgs = {
  readonly ctx: SignInCtx;
  readonly device: LoadPasskeyDevice;
  readonly keep: (code: string) => void;
};

const HTTP_NOT_FOUND = 404;

async function refusal(res: Response): Promise<Error> {
  const error = recordOf(await res.json().catch(() => null))['error'];
  if (typeof error === 'string' && isAuthErrorCode(error))
    return new AuthFlowError(error);
  if (error === PASSKEY_ERROR.unknownPasskey)
    return new PasskeyRefusedError('unknown_passkey');
  if (error === PASSKEY_ERROR.recoveryCodeRefused)
    return new PasskeyRefusedError('wrong_code');
  return new PasskeyRefusedError(
    res.status === HTTP_NOT_FOUND ? 'unavailable' : 'refused'
  );
}

async function post(
  { config }: SignInCtx,
  path: string,
  body: object,
  bearer: string | null
): Promise<Response> {
  const res = await postJson(
    config.fetch,
    apiUrl(config.baseURL, `/auth/passkey/${path}`),
    body,
    bearer
  );
  if (!res.ok) throw await refusal(res);
  return res;
}

function isOptions(
  value: unknown
): value is PasskeyCreationOptions & PasskeyRequestOptions {
  return typeof recordOf(value)['challenge'] === 'string';
}

async function ask(
  ctx: SignInCtx,
  body: { readonly purpose: PasskeyPurpose },
  bearer: string | null
): Promise<PasskeyCreationOptions & PasskeyRequestOptions> {
  const options: unknown = await (
    await post(ctx, 'options', body, bearer)
  ).json();
  if (!isOptions(options)) throw new PasskeyRefusedError('refused');
  return options;
}

async function recoveryCodeIn(res: Response): Promise<string> {
  const code = recordOf(await res.json())['recoveryCode'];
  if (typeof code !== 'string' || code.length === 0)
    throw new PasskeyRefusedError('refused');
  return code;
}

async function registerPasskey(
  { ctx, device, keep }: PasskeyArgs,
  asked: Extract<PasskeyAttempt, { readonly name: string } | { code: string }>
): Promise<void> {
  const previous = await ctx.bearerStore.read();
  const bearer = asked.purpose === 'connect' ? previous : null;
  const options = await ask(ctx, asked, bearer);
  const passkey = await onPasskeyDevice(async () =>
    (await device()).create(options)
  );
  const res = await post(ctx, 'register', { passkey }, bearer);
  const code = await recoveryCodeIn(res.clone());
  try {
    await persistSessionFromResponse(ctx, res);
  } finally {
    keep(code);
  }
  if (asked.purpose !== 'connect') await retireReplacedSession(ctx, previous);
}

async function signInWithPasskey({ ctx, device }: PasskeyArgs): Promise<void> {
  const previous = await ctx.bearerStore.read();
  const options = await ask(ctx, { purpose: 'sign-in' }, null);
  const passkey = await onPasskeyDevice(async () =>
    (await device()).get(options)
  );
  const res = await post(ctx, 'sign-in', { passkey }, null);
  await persistSessionFromResponse(ctx, res);
  await retireReplacedSession(ctx, previous);
}

async function renewRecoveryCode({
  ctx,
  device,
  keep,
}: PasskeyArgs): Promise<void> {
  const bearer = await ctx.bearerStore.read();
  const options = await ask(ctx, { purpose: 'renew-code' }, bearer);
  const passkey = await onPasskeyDevice(async () =>
    (await device()).get(options)
  );
  keep(
    await recoveryCodeIn(await post(ctx, 'recovery-code', { passkey }, bearer))
  );
}

export function attemptPasskey(
  args: PasskeyArgs,
  asked: PasskeyAttempt
): Promise<void> {
  switch (asked.purpose) {
    case 'sign-in':
      return signInWithPasskey(args);
    case 'renew-code':
      return renewRecoveryCode(args);
    default:
      return registerPasskey(args, asked);
  }
}
