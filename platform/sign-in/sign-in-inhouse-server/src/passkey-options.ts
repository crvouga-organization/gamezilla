import { AUTH_PASSKEY_CHALLENGE_TTL_MS } from '@platform/sign-in-inhouse-shared/auth-constants';
import type {
  PasskeyAssertion,
  PasskeyAttestation,
  PasskeyCreationOptions,
  PasskeyRequestOptions,
} from '@platform/sign-in-inhouse-shared/passkey-ceremony';
import { fieldOf } from './json-record';
import type { PasskeyRelyingParty } from './passkey-relying-party';
import type { Passkey } from './passkey-repository';

export const ES256 = -7;
const RS256 = -257;
export const PASSKEY_ALGORITHMS: readonly number[] = [ES256, RS256];

const BASE64URL = /^[A-Za-z0-9_-]+$/;
const CREDENTIAL_ID_MAX_LENGTH = 1364;
const TRANSPORTS = ['ble', 'cable', 'hybrid', 'internal', 'nfc', 'usb'];
const LABEL_MAX_LENGTH = 64;

function base64Url(value: string): string {
  return btoa(value)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

export function userHandleFor(userId: string): string {
  return base64Url(userId);
}

function bytesField(raw: unknown, key: string): string | null {
  const value = fieldOf(raw, key);
  return typeof value === 'string' && BASE64URL.test(value) ? value : null;
}

function credentialIdIn(raw: unknown): string | null {
  const id = bytesField(raw, 'id');
  return id !== null && id.length <= CREDENTIAL_ID_MAX_LENGTH ? id : null;
}

export function passkeyLabel(raw: string, fallback: string): string {
  const label = [...raw.replaceAll(/[\p{C}\s]+/gu, ' ').trim()]
    .slice(0, LABEL_MAX_LENGTH)
    .join('');
  return label.length > 0 ? label : fallback;
}

export function creationOptions(args: {
  readonly party: PasskeyRelyingParty;
  readonly challenge: string;
  readonly userId: string;
  readonly label: string;
}): PasskeyCreationOptions {
  const { party, label } = args;
  return {
    challenge: args.challenge,
    rp: { id: party.rpId, name: party.rpName },
    user: { id: userHandleFor(args.userId), name: label, displayName: label },
    pubKeyCredParams: PASSKEY_ALGORITHMS.map((alg) => ({
      type: 'public-key',
      alg,
    })),
    timeout: AUTH_PASSKEY_CHALLENGE_TTL_MS,
    attestation: 'none',
    authenticatorSelection: {
      residentKey: 'required',
      requireResidentKey: true,
      userVerification: 'required',
    },
  };
}

export function requestOptions(args: {
  readonly party: PasskeyRelyingParty;
  readonly challenge: string;
  readonly only: Passkey | null;
}): PasskeyRequestOptions {
  const { only } = args;
  return {
    challenge: args.challenge,
    rpId: args.party.rpId,
    timeout: AUTH_PASSKEY_CHALLENGE_TTL_MS,
    userVerification: 'required',
    allowCredentials:
      only === null
        ? []
        : [
            {
              type: 'public-key',
              id: only.credentialId,
              transports: only.transports,
            },
          ],
  };
}

export function readAttestation(raw: unknown): PasskeyAttestation | null {
  const id = credentialIdIn(raw);
  const clientDataJSON = bytesField(raw, 'clientDataJSON');
  const attestationObject = bytesField(raw, 'attestationObject');
  if (id === null || clientDataJSON === null || attestationObject === null)
    return null;
  const named = fieldOf(raw, 'transports');
  return {
    id,
    clientDataJSON,
    attestationObject,
    transports: Array.isArray(named)
      ? TRANSPORTS.filter((transport) => named.includes(transport))
      : [],
  };
}

export function readAssertion(raw: unknown): PasskeyAssertion | null {
  const id = credentialIdIn(raw);
  const clientDataJSON = bytesField(raw, 'clientDataJSON');
  const authenticatorData = bytesField(raw, 'authenticatorData');
  const signature = bytesField(raw, 'signature');
  if (
    id === null ||
    clientDataJSON === null ||
    authenticatorData === null ||
    signature === null
  )
    return null;
  return {
    id,
    clientDataJSON,
    authenticatorData,
    signature,
    userHandle: bytesField(raw, 'userHandle'),
  };
}
