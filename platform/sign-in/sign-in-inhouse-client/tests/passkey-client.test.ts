import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AuthFlowError } from '@platform/sign-in-client/auth-flow-error';
import { createInhouseAuthClient } from '@platform/sign-in-inhouse-client/create-inhouse-auth-client';
import { passkeysOn } from '@platform/sign-in-inhouse-client/passkey-requests';
import {
  base64UrlOf,
  bytesOf,
} from '@platform/sign-in-inhouse-client/web-passkey-device';
import { createBearerTokenStore } from '@platform/sign-in-inhouse-shared/bearer-token-store';
import type { PasskeyDevice } from '@platform/sign-in-inhouse-shared/passkey-ceremony';
import { PasskeyRefusedError } from '@platform/sign-in-shared/passkey-client';

const CODE = 'ABCDE-FGHJK-MNPQR-STVWX-YZ012';

type Sent = {
  readonly path: string;
  readonly body: unknown;
  readonly authorization: string | null;
};

const DEVICE: PasskeyDevice = {
  create: () =>
    Promise.resolve({
      id: 'made',
      clientDataJSON: 'data',
      attestationObject: 'object',
      transports: ['internal'],
    }),
  get: () =>
    Promise.resolve({
      id: 'made',
      clientDataJSON: 'data',
      authenticatorData: 'auth',
      signature: 'sig',
      userHandle: 'who',
    }),
};

function refusingDevice(error: unknown): PasskeyDevice {
  return {
    create: () => Promise.reject(error),
    get: () => Promise.reject(error),
  };
}

async function clientAnswering(
  answers: Readonly<Record<string, () => Response>>,
  options: { device?: PasskeyDevice; bearer?: string } = {}
) {
  const sent: Sent[] = [];
  const bearerStore = createBearerTokenStore({
    storageKey: 'myapp.auth.bearer',
  });
  if (options.bearer !== undefined) await bearerStore.write(options.bearer);
  const port = createInhouseAuthClient({
    baseURL: 'https://api.test',
    callbackUrl: 'https://app.test/sso-callback',
    ...createHarnessClock(),
    bearerStore,
    loadPasskeys: () => Promise.resolve(passkeysOn(options.device ?? DEVICE)),
    fetch: (input, init) => {
      const path = new URL(String(input)).pathname.replace('/api/auth/', '');
      sent.push({
        path,
        body:
          typeof init?.body === 'string'
            ? (JSON.parse(init.body) as unknown)
            : null,
        authorization: new Headers(init?.headers).get('authorization'),
      });
      const answer = answers[path];
      if (answer === undefined) throw new Error(`Unexpected request ${path}`);
      return Promise.resolve(answer());
    },
  });
  return { passkeys: present(port.passkeys, 'passkeys'), sent, bearerStore };
}

const ok = (body: object) => () => Response.json(body);
const refused = (status: number, error: string) => () =>
  Response.json({ error }, { status });
const OPTIONS = ok({ challenge: 'ask' });
const SESSION = {
  token: 'new-bearer',
  user: { id: 'person', email: null, name: null },
};
const OPENED = {
  'passkey/options': OPTIONS,
  'passkey/register': ok({ ...SESSION, recoveryCode: CODE }),
  'passkey/sign-in': ok(SESSION),
  'passkey/recovery-code': ok({ recoveryCode: CODE }),
  session: ok(SESSION),
  'sign-out': ok({}),
};

describe('a passkey on this device', () => {
  test('opens a new account and hands over its recovery code once', async () => {
    const { passkeys, sent, bearerStore } = await clientAnswering(OPENED);
    const shown: (string | null)[] = [];
    const stop = passkeys.unsavedRecoveryCode.subscribe(() =>
      shown.push(passkeys.unsavedRecoveryCode.getSnapshot())
    );
    await passkeys.attempt({ purpose: 'create', name: 'BraveOtter' });
    expect(sent.map(({ path }) => path)).toEqual([
      'passkey/options',
      'passkey/register',
      'session',
    ]);
    expect(sent[0]).toMatchObject({
      body: { purpose: 'create', name: 'BraveOtter' },
      authorization: null,
    });
    expect(await bearerStore.read()).toBe('new-bearer');
    passkeys.unsavedRecoveryCode.publish(null);
    stop();
    await passkeys.attempt({ purpose: 'renew-code' });
    expect(shown).toEqual([CODE, null]);
  });

  test('signs in and ends the session it replaces', async () => {
    const { passkeys, sent, bearerStore } = await clientAnswering(OPENED, {
      bearer: 'old-bearer',
    });
    await passkeys.attempt({ purpose: 'sign-in' });
    expect(sent.at(-1)).toMatchObject({
      path: 'sign-out',
      authorization: 'Bearer old-bearer',
    });
    expect(await bearerStore.read()).toBe('new-bearer');
    expect(passkeys.unsavedRecoveryCode.getSnapshot()).toBeNull();
  });

  test('connects under the session that is signed in', async () => {
    const { passkeys, sent } = await clientAnswering(OPENED, {
      bearer: 'mine',
    });
    await passkeys.attempt({ purpose: 'connect', name: 'BraveOtter' });
    expect(sent.slice(0, 2).map((one) => one.authorization)).toEqual([
      'Bearer mine',
      'Bearer mine',
    ]);
    expect(sent.some(({ path }) => path === 'sign-out')).toBe(false);
  });

  test('takes a recovery code', async () => {
    const { passkeys, sent } = await clientAnswering(OPENED);
    await passkeys.attempt({ purpose: 'recover', code: 'typed code' });
    expect(sent[0]?.body).toEqual({ purpose: 'recover', code: 'typed code' });
    expect(passkeys.unsavedRecoveryCode.getSnapshot()).toBe(CODE);
  });
});

describe('a refusal is explained', () => {
  test.each([
    ['NotAllowedError', AuthFlowError, { code: 'cancelled' }],
    ['AbortError', AuthFlowError, { code: 'cancelled' }],
    ['SecurityError', PasskeyRefusedError, { refusal: 'unavailable' }],
    ['NotSupportedError', PasskeyRefusedError, { refusal: 'unavailable' }],
  ] as const)('when the device says %s', async (name, kind, detail) => {
    const { passkeys, bearerStore } = await clientAnswering(OPENED, {
      device: refusingDevice(new DOMException('no', name)),
      bearer: 'kept',
    });
    const asked = passkeys.attempt({ purpose: 'sign-in' });
    await expect(asked).rejects.toBeInstanceOf(kind);
    await expect(asked).rejects.toMatchObject(detail);
    expect(await bearerStore.read()).toBe('kept');
  });

  test.each([
    [401, 'expired', { code: 'expired' }],
    [409, 'identity_already_linked', { code: 'identity_already_linked' }],
    [401, 'unknown_passkey', { refusal: 'unknown_passkey' }],
    [401, 'recovery_code_refused', { refusal: 'wrong_code' }],
    [401, 'passkey_refused', { refusal: 'refused' }],
    [404, 'not_found', { refusal: 'unavailable' }],
  ] as const)(
    'when the server answers %i %s',
    async (status, error, detail) => {
      const { passkeys } = await clientAnswering({
        ...OPENED,
        'passkey/options': refused(status, error),
      });
      await expect(
        passkeys.attempt({ purpose: 'recover', code: 'x' })
      ).rejects.toMatchObject(detail);
      expect(passkeys.unsavedRecoveryCode.getSnapshot()).toBeNull();
    }
  );
});

test('bytes keep their value on the way to the device and back', () => {
  const bytes = new Uint8Array([0, 255, 254, 62, 63, 1]);
  const text = base64UrlOf(bytes.buffer);
  expect(text).toMatch(/^[\w-]+$/);
  expect([...bytesOf(text)]).toEqual([...bytes]);
});
