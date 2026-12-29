import {
  bytesOf,
  decoded,
  derived,
  derivedPushKey,
  joined,
  type PushKey,
} from './push-keys';

const SALT_BYTES = 16;
const CONTENT_KEY_BYTES = 16;
const NONCE_BYTES = 12;
const SHARED_BYTES = 32;
const RECORD_SIZE = [0, 0, 16, 0] as const;
const LAST_RECORD = 2;

export type PushReader = {
  readonly messageKey: string;
  readonly messageSecret: string;
};

export type OncePushKey = {
  readonly salt: Uint8Array<ArrayBuffer>;
  readonly key: PushKey;
};

async function sharedWith(
  reader: Uint8Array<ArrayBuffer>,
  { privateKey }: PushKey
): Promise<Uint8Array<ArrayBuffer>> {
  const theirs = await crypto.subtle.importKey(
    'raw',
    reader,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: theirs },
    privateKey,
    SHARED_BYTES * 8
  );
  return new Uint8Array(bits, 0, SHARED_BYTES);
}

export async function encryptedPush(
  reader: PushReader,
  text: string,
  once: OncePushKey
): Promise<Uint8Array<ArrayBuffer>> {
  const theirs = decoded(reader.messageKey);
  const ours = once.key.publicKey;
  const input = await derived(await sharedWith(theirs, once.key), {
    salt: decoded(reader.messageSecret),
    info: joined(bytesOf('WebPush: info\0'), theirs, ours),
    bytes: 32,
  });
  const [contentKey, nonce] = await Promise.all([
    derived(input, {
      salt: once.salt,
      info: bytesOf('Content-Encoding: aes128gcm\0'),
      bytes: CONTENT_KEY_BYTES,
    }),
    derived(input, {
      salt: once.salt,
      info: bytesOf('Content-Encoding: nonce\0'),
      bytes: NONCE_BYTES,
    }),
  ]);
  const key = await crypto.subtle.importKey(
    'raw',
    contentKey,
    'AES-GCM',
    false,
    ['encrypt']
  );
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce },
    key,
    joined(bytesOf(text), Uint8Array.of(LAST_RECORD))
  );
  return joined(
    once.salt,
    Uint8Array.of(...RECORD_SIZE, ours.length),
    ours,
    new Uint8Array(sealed, 0, sealed.byteLength)
  );
}

export async function oncePushKey(
  secret: string,
  messageId: string
): Promise<OncePushKey> {
  const [salt, key] = await Promise.all([
    derived(bytesOf(secret), {
      salt: new Uint8Array(SALT_BYTES),
      info: bytesOf(`web push salt ${messageId}`),
      bytes: SALT_BYTES,
    }),
    derivedPushKey(secret, `web push message ${messageId}`, 'ECDH'),
  ]);
  return { salt, key };
}
