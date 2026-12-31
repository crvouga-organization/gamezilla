// @io-wall-ok platform
import { assert } from '@platform/assert-shared/singleton';
import { maybeMissing } from '@platform/browser-client/maybe-missing';
import type {
  PasskeyAssertion,
  PasskeyAttestation,
  PasskeyCreationOptions,
  PasskeyDevice,
  PasskeyRequestOptions,
} from '@platform/sign-in-inhouse-shared/passkey-ceremony';
import { passkeysUnavailable } from './device-refusal';
import { passkeysOn } from './passkey-requests';

const MAX_PASSKEY_BYTES = 1_048_576;

const TRANSPORTS: readonly AuthenticatorTransport[] = [
  'ble',
  'hybrid',
  'internal',
  'nfc',
  'usb',
];

export function bytesOf(base64Url: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64Url.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function base64UrlOf(bytes: ArrayBuffer): string {
  assert.inRange(
    bytes.byteLength,
    0,
    MAX_PASSKEY_BYTES,
    'a passkey answer stays small'
  );
  let binary = '';
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

async function create(
  options: PasskeyCreationOptions
): Promise<PasskeyAttestation> {
  const made = await navigator.credentials.create({
    publicKey: {
      ...options,
      challenge: bytesOf(options.challenge),
      user: { ...options.user, id: bytesOf(options.user.id) },
      pubKeyCredParams: options.pubKeyCredParams.map((param) => ({ ...param })),
    },
  });
  if (
    !(made instanceof PublicKeyCredential) ||
    !(made.response instanceof AuthenticatorAttestationResponse)
  )
    throw passkeysUnavailable();
  const { response } = made;
  return {
    id: base64UrlOf(made.rawId),
    clientDataJSON: base64UrlOf(response.clientDataJSON),
    attestationObject: base64UrlOf(response.attestationObject),
    transports: maybeMissing(response.getTransports)?.call(response) ?? [],
  };
}

async function get(options: PasskeyRequestOptions): Promise<PasskeyAssertion> {
  const chosen = await navigator.credentials.get({
    publicKey: {
      ...options,
      challenge: bytesOf(options.challenge),
      allowCredentials: options.allowCredentials.map(
        ({ id, transports, type }) => ({
          type,
          id: bytesOf(id),
          transports: TRANSPORTS.filter((known) => transports.includes(known)),
        })
      ),
    },
  });
  if (
    !(chosen instanceof PublicKeyCredential) ||
    !(chosen.response instanceof AuthenticatorAssertionResponse)
  )
    throw passkeysUnavailable();
  const { response } = chosen;
  return {
    id: base64UrlOf(chosen.rawId),
    clientDataJSON: base64UrlOf(response.clientDataJSON),
    authenticatorData: base64UrlOf(response.authenticatorData),
    signature: base64UrlOf(response.signature),
    userHandle:
      response.userHandle === null ? null : base64UrlOf(response.userHandle),
  };
}

const WEB_PASSKEY_DEVICE: PasskeyDevice = { create, get };

export const WEB_PASSKEYS = passkeysOn(WEB_PASSKEY_DEVICE);
