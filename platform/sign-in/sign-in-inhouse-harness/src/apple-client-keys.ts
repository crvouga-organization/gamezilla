// @io-wall-ok random

export type AppleClientKeys = {
  readonly privateJwk: JsonWebKey;
  readonly publicJwk: JsonWebKey;
};

async function createAppleClientKeys(): Promise<AppleClientKeys> {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  );
  const {
    key_ops: _ops,
    ext: _ext,
    ...privateJwk
  } = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const { d: _d, ...publicJwk } = privateJwk;
  return { privateJwk, publicJwk };
}

const APPLE_CLIENT_KEYS: Promise<AppleClientKeys> = createAppleClientKeys();

export function sharedAppleKeys(): Promise<AppleClientKeys> {
  return APPLE_CLIENT_KEYS;
}
