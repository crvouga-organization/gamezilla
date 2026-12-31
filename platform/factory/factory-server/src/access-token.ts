import {
  arrayOf,
  checked,
  isObjectValue,
  isString,
  objectOf,
} from '@platform/factory-shared/checked-shape';

export type AccessRule = {
  readonly issuer: string;
  readonly audience: string;
};
export type AccessKey = {
  readonly kid: string;
  readonly kty: string;
  readonly n: string;
  readonly e: string;
};

const ALGORITHM = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const;
const isKeys = objectOf({
  keys: arrayOf(
    objectOf({ kid: isString, kty: isString, n: isString, e: isString })
  ),
});

export function parseAccessKeys(body: unknown): readonly AccessKey[] {
  return checked(isKeys, body, 'the sign-in keys').keys;
}

function bytes(part: string) {
  const text = atob(part.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(text, (letter) => letter.charCodeAt(0));
}

function claims(part: string): Readonly<Record<string, unknown>> {
  const value: unknown = JSON.parse(new TextDecoder().decode(bytes(part)));
  if (!isObjectValue(value)) throw new Error('Expected claims');
  return value;
}

function current(
  { iss, aud, exp }: Readonly<Record<string, unknown>>,
  rule: AccessRule,
  now: number
): boolean {
  const audiences: readonly unknown[] = Array.isArray(aud) ? aud : [aud];
  return (
    iss === rule.issuer &&
    audiences.includes(rule.audience) &&
    typeof exp === 'number' &&
    exp * 1000 > now
  );
}

async function signed(
  key: AccessKey,
  text: string,
  signature: string
): Promise<boolean> {
  const { kty, n, e } = key;
  const imported = await crypto.subtle.importKey(
    'jwk',
    { kty, n, e, alg: 'RS256' },
    ALGORITHM,
    false,
    ['verify']
  );
  return crypto.subtle.verify(
    ALGORITHM,
    imported,
    bytes(signature),
    new TextEncoder().encode(text)
  );
}

async function verified(
  token: string,
  rule: AccessRule,
  keys: readonly AccessKey[],
  now: number
): Promise<string | undefined> {
  const [header = '', payload = '', signature = '', extra] = token.split('.');
  if (!signature || extra !== undefined) return undefined;
  const { alg, kid } = claims(header);
  const key = keys.find((candidate) => candidate.kid === kid);
  if (alg !== 'RS256' || key === undefined) return undefined;
  if (!(await signed(key, `${header}.${payload}`, signature))) return undefined;
  const body = claims(payload);
  if (!current(body, rule, now)) return undefined;
  return isString(body['email']) ? body['email'] : 'service';
}

export async function accessIdentity(
  token: string,
  rule: AccessRule,
  keys: readonly AccessKey[],
  now: number
): Promise<string | undefined> {
  try {
    return await verified(token, rule, keys, now);
  } catch {
    return undefined;
  }
}
