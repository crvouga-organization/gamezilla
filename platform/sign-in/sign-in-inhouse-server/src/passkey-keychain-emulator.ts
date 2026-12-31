import { createECDH, createHash, createPrivateKey, sign } from 'node:crypto';
import { present } from '@platform/assert-shared/present';
import type {
  PasskeyAssertion,
  PasskeyAttestation,
  PasskeyCreationOptions,
  PasskeyDevice,
  PasskeyRequestOptions,
} from '@platform/sign-in-inhouse-shared/passkey-ceremony';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import { ES256 } from './passkey-options';

const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;
const NEW_KEY = 0x40;

type KeptPasskey = {
  readonly id: string;
  readonly rpId: string;
  readonly userHandle: string;
  readonly label: string;
  readonly privateKey: Buffer;
  signCount: number;
};

export type PasskeyMischief = {
  readonly origin?: string;
  readonly rpId?: string;
  readonly challenge?: string;
  readonly type?: string;
  readonly verified?: boolean;
  readonly signCount?: number;
  readonly crossOrigin?: boolean;
  readonly keptAs?: KeptPasskey;
  readonly certificate?: boolean;
};

export type PasskeyKeychainEmulator = {
  readonly kept: () => readonly KeptPasskey[];
  readonly forget: (id: string) => void;
  readonly device: (origin: string) => PasskeyDevice;
  readonly attest: (
    options: PasskeyCreationOptions,
    origin: string,
    mischief?: PasskeyMischief
  ) => PasskeyAttestation;
  readonly prove: (
    options: PasskeyRequestOptions,
    origin: string,
    mischief?: PasskeyMischief
  ) => PasskeyAssertion;
};

function sha256(bytes: string | Uint8Array): Buffer {
  return createHash('sha256').update(bytes).digest();
}

function publicPoint(privateKey: Buffer): { x: Buffer; y: Buffer } {
  const curve = createECDH('prime256v1');
  curve.setPrivateKey(privateKey);
  const point = curve.getPublicKey();
  return { x: point.subarray(1, 33), y: point.subarray(33, 65) };
}

function signWith(privateKey: Buffer, message: Uint8Array): string {
  const { x, y } = publicPoint(privateKey);
  const key = createPrivateKey({
    format: 'jwk',
    key: {
      kty: 'EC',
      crv: 'P-256',
      d: privateKey.toString('base64url'),
      x: x.toString('base64url'),
      y: y.toString('base64url'),
    },
  });
  return sign('sha256', message, key).toString('base64url');
}

function authenticatorData(args: {
  readonly rpId: string;
  readonly flags: number;
  readonly signCount: number;
  readonly key?: KeptPasskey;
}): Buffer {
  const count = Buffer.alloc(4);
  count.writeUInt32BE(args.signCount);
  const parts = [sha256(args.rpId), Buffer.from([args.flags]), count];
  if (args.key !== undefined) {
    const id = Buffer.from(args.key.id, 'base64url');
    const { x, y } = publicPoint(args.key.privateKey);
    const cose = new Map<number, number | Uint8Array>([
      [1, 2],
      [3, ES256],
      [-1, 1],
      [-2, Uint8Array.from(x)],
      [-3, Uint8Array.from(y)],
    ]);
    const length = Buffer.alloc(2);
    length.writeUInt16BE(id.length);
    parts.push(Buffer.alloc(16), length, id, Buffer.from(isoCBOR.encode(cose)));
  }
  return Buffer.concat(parts);
}

function clientData(
  type: string,
  challenge: string,
  origin: string,
  mischief: PasskeyMischief
): string {
  return Buffer.from(
    JSON.stringify({
      type: mischief.type ?? type,
      challenge: mischief.challenge ?? challenge,
      origin: mischief.origin ?? origin,
      crossOrigin: mischief.crossOrigin ?? false,
    })
  ).toString('base64url');
}

function dismissed(): never {
  throw new DOMException('No passkey was chosen', 'NotAllowedError');
}

function flagsFor({ verified = true }: PasskeyMischief): number {
  return verified ? USER_PRESENT | USER_VERIFIED : USER_PRESENT;
}

function attestationBy(
  key: KeptPasskey,
  asked: PasskeyCreationOptions,
  origin: string,
  mischief: PasskeyMischief
): PasskeyAttestation {
  const authData = authenticatorData({
    rpId: key.rpId,
    flags: flagsFor(mischief) | NEW_KEY,
    signCount: key.signCount,
    key,
  });
  const certified = mischief.certificate === true;
  const statement = new Map<string, Uint8Array[]>(
    certified ? [['x5c', [Uint8Array.of(48, 0)]]] : []
  );
  const attestation = new Map<
    string,
    string | Uint8Array | Map<string, Uint8Array[]>
  >([
    ['fmt', certified ? 'packed' : 'none'],
    ['attStmt', statement],
    ['authData', Uint8Array.from(authData)],
  ]);
  return {
    id: key.id,
    clientDataJSON: clientData(
      'webauthn.create',
      asked.challenge,
      origin,
      mischief
    ),
    attestationObject: Buffer.from(isoCBOR.encode(attestation)).toString(
      'base64url'
    ),
    transports: ['internal', 'hybrid'],
  };
}

function assertionBy(
  key: KeptPasskey,
  asked: PasskeyRequestOptions,
  origin: string,
  mischief: PasskeyMischief
): PasskeyAssertion {
  const authData = authenticatorData({
    rpId: mischief.rpId ?? asked.rpId,
    flags: flagsFor(mischief),
    signCount: mischief.signCount ?? key.signCount,
  });
  const clientDataJSON = clientData(
    'webauthn.get',
    asked.challenge,
    origin,
    mischief
  );
  const signed = Buffer.concat([
    authData,
    sha256(Buffer.from(clientDataJSON, 'base64url')),
  ]);
  return {
    id: key.id,
    clientDataJSON,
    authenticatorData: authData.toString('base64url'),
    signature: signWith(key.privateKey, signed),
    userHandle: key.userHandle,
  };
}

function keyChosenFrom(
  keys: readonly KeptPasskey[],
  asked: PasskeyRequestOptions
): KeptPasskey {
  const allowed = asked.allowCredentials.map(({ id }) => id);
  return (
    keys.findLast(
      ({ id, rpId }) =>
        rpId === asked.rpId && (allowed.length === 0 || allowed.includes(id))
    ) ?? dismissed()
  );
}

export function createPasskeyKeychainEmulator(
  createId: CreateId,
  options: { readonly counts?: boolean } = {}
): PasskeyKeychainEmulator {
  const keys: KeptPasskey[] = [];
  const forget = (id: string) => {
    const at = keys.findIndex((key) => key.id === id);
    if (at >= 0) keys.splice(at, 1);
  };
  const attest: PasskeyKeychainEmulator['attest'] = (
    asked,
    origin,
    mischief = {}
  ) => {
    const key: KeptPasskey = {
      id: sha256(`id:${createId()}`).subarray(0, 16).toString('base64url'),
      userHandle: asked.user.id,
      label: asked.user.name,
      privateKey: sha256(`key:${createId()}`),
      signCount: options.counts === true ? 1 : 0,
      ...mischief.keptAs,
      rpId: mischief.rpId ?? asked.rp.id,
    };
    for (const old of keys.filter(
      (other) => other.rpId === key.rpId && other.userHandle === key.userHandle
    ))
      forget(old.id);
    keys.push(key);
    return attestationBy(key, asked, origin, mischief);
  };
  const prove: PasskeyKeychainEmulator['prove'] = (
    asked,
    origin,
    mischief = {}
  ) => {
    const key = mischief.keptAs ?? keyChosenFrom(keys, asked);
    if (options.counts === true) key.signCount += 1;
    return assertionBy(key, asked, origin, mischief);
  };
  return {
    kept: () => [...keys],
    forget,
    attest,
    prove,
    device: (origin) => ({
      create: (asked) =>
        new Promise((resolve) => resolve(attest(asked, origin))),
      get: (asked) => new Promise((resolve) => resolve(prove(asked, origin))),
    }),
  };
}

export function lastKept(keychain: PasskeyKeychainEmulator): KeptPasskey {
  return present(keychain.kept().at(-1), 'the passkey kept last');
}
